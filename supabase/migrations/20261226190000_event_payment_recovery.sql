-- Payment recovery for late Paystack confirmations, oversell prevention and tracked refunds.
-- Apply only after the preceding Events & Clubs migrations.

create table if not exists public.event_payment_recoveries (
  id uuid primary key default gen_random_uuid(),
  order_reference text not null unique,
  payment_kind text not null check (payment_kind in ('event_activation','event_ticket')),
  paystack_transaction_id bigint not null unique,
  amount_subunits bigint not null check (amount_subunits > 0),
  currency text not null default 'KES' check (currency = 'KES'),
  reason text not null,
  refund_reference text not null unique,
  status text not null default 'required'
    check (status in ('required','initiating','pending','processing','needs_attention','processed','failed','initiation_failed')),
  paystack_refund_id bigint,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  processed_at timestamptz
);
alter table public.event_payment_recoveries enable row level security;
revoke all on public.event_payment_recoveries from anon, authenticated;
create index if not exists event_payment_recoveries_status_idx
  on public.event_payment_recoveries(status, created_at);

-- Keep every activation reference. Only one unexpired pending attempt per event is allowed.
alter table public.event_activation_orders drop constraint if exists event_activation_orders_event_id_key;
alter table public.event_activation_orders drop constraint if exists event_activation_orders_status_check;
alter table public.event_activation_orders
  add constraint event_activation_orders_status_check
  check (status in ('pending','paid','failed','expired','refund_required','refund_pending','refunded','refund_failed'));
create unique index if not exists event_activation_one_pending_per_event_idx
  on public.event_activation_orders(event_id) where status='pending';

alter table public.event_ticket_orders drop constraint if exists event_ticket_orders_status_check;
alter table public.event_ticket_orders
  add constraint event_ticket_orders_status_check
  check (status in ('pending','paid','failed','expired','refund_required','refund_pending','refunded','refund_failed'));

create or replace function public.create_event_activation_order(
  p_reference text, p_event_id uuid, p_organiser_id text
) returns public.event_activation_orders
language plpgsql security definer set search_path=public
as $$
declare
  v_event public.events;
  v_order public.event_activation_orders;
begin
  select * into v_event from public.events where id=p_event_id for update;
  if not found or v_event.organiser_id<>p_organiser_id or v_event.entry_mode<>'free'
    then raise exception 'Event is not eligible for activation'; end if;
  if v_event.status='published' then
    select * into v_order from public.event_activation_orders
      where event_id=p_event_id and status='paid' order by paid_at desc limit 1;
    if found then return v_order; end if;
    raise exception 'Event is already published';
  end if;
  if v_event.status<>'activation_pending' then raise exception 'Event is not awaiting activation'; end if;

  select * into v_order from public.event_activation_orders
    where event_id=p_event_id and status='pending' order by created_at desc limit 1 for update;
  if found then
    if v_order.expires_at>now() then return v_order; end if;
    update public.event_activation_orders set status='expired' where id=v_order.id;
  end if;

  insert into public.event_activation_orders(reference,event_id,organiser_id)
    values(p_reference,p_event_id,p_organiser_id) returning * into v_order;
  return v_order;
end $$;
revoke all on function public.create_event_activation_order(text,uuid,text) from public,anon,authenticated;
grant execute on function public.create_event_activation_order(text,uuid,text) to service_role;

create or replace function public.complete_event_activation_order(p_reference text,p_transaction_id bigint)
returns jsonb language plpgsql security definer set search_path=public
as $$
declare
  v_order public.event_activation_orders;
  v_event public.events;
  v_reason text;
  v_status text;
begin
  select * into v_order from public.event_activation_orders where reference=p_reference for update;
  if not found then raise exception 'Activation order not found'; end if;
  if v_order.status='paid' then
    return jsonb_build_object('success',true,'already_completed',true,'event_id',v_order.event_id);
  end if;
  if v_order.status in ('refund_required','refund_pending','refunded','refund_failed') then
    return jsonb_build_object('success',false,'refund_required',true,'reason','This activation payment is already marked for refund');
  end if;
  -- An expired reservation can still represent a genuine successful Paystack charge.
  if v_order.status not in ('pending','expired') then raise exception 'Activation order cannot be completed'; end if;

  select * into v_event from public.events where id=v_order.event_id for update;
  if not found or v_event.organiser_id<>v_order.organiser_id or v_event.entry_mode<>'free' then
    v_reason := 'The event is no longer eligible for activation';
  elsif v_event.status='activation_pending' then
    update public.event_activation_orders set status='paid',paystack_transaction_id=p_transaction_id,paid_at=now()
      where id=v_order.id;
    update public.events set status='published',activation_payment_reference=p_reference,updated_at=now()
      where id=v_order.event_id and status='activation_pending';
    return jsonb_build_object('success',true,'already_completed',false,'event_id',v_order.event_id);
  else
    v_reason := 'The event was already activated or its status changed before this payment completed';
  end if;

  update public.event_activation_orders set status='refund_required',
    paystack_transaction_id=p_transaction_id where id=v_order.id;
  insert into public.event_payment_recoveries(
    order_reference,payment_kind,paystack_transaction_id,amount_subunits,reason,refund_reference
  ) values (
    p_reference,'event_activation',p_transaction_id,v_order.amount_subunits,v_reason,
    'chuka-refund-'||substr(md5(p_reference),1,32)
  ) on conflict(order_reference) do nothing;
  return jsonb_build_object('success',false,'refund_required',true,'reason',v_reason,'event_id',v_order.event_id);
end $$;
revoke all on function public.complete_event_activation_order(text,bigint) from public,anon,authenticated;
grant execute on function public.complete_event_activation_order(text,bigint) to service_role;

create or replace function public.complete_event_ticket_order(
  p_reference text, p_transaction_id bigint, p_tickets jsonb
) returns jsonb language plpgsql security definer set search_path=public
as $$
declare
  v_order public.event_ticket_orders;
  v_type public.event_ticket_types;
  v_event public.events;
  v_item jsonb;
  v_sold bigint;
  v_reserved bigint;
  v_count integer:=0;
  v_reason text;
begin
  select * into v_order from public.event_ticket_orders where reference=p_reference for update;
  if not found then raise exception 'Ticket order not found'; end if;
  if v_order.status='paid' then
    return jsonb_build_object('success',true,'already_completed',true,'order_id',v_order.id);
  end if;
  if v_order.status in ('refund_required','refund_pending','refunded','refund_failed') then
    return jsonb_build_object('success',false,'refund_required',true,'reason','This ticket payment is already marked for refund');
  end if;
  if v_order.status not in ('pending','expired') then raise exception 'Ticket order cannot be completed'; end if;
  if jsonb_typeof(p_tickets)<>'array' or jsonb_array_length(p_tickets)<>v_order.quantity
    then raise exception 'Ticket payload does not match order quantity'; end if;

  -- Recheck that the event is still publicly available after payment.
  select * into v_event from public.events where id=v_order.event_id for update;
  if not found or v_event.status<>'published' or v_event.visibility<>'public' then
    v_reason := 'The event is no longer publicly available';
  end if;

  -- This lock serializes all ticket sales and completions for this ticket type.
  select * into v_type from public.event_ticket_types where id=v_order.ticket_type_id for update;
  if not found then
    v_reason := coalesce(v_reason,'The ticket type no longer exists');
  elsif v_reason is null then
    select count(*) into v_sold from public.event_tickets
      where ticket_type_id=v_order.ticket_type_id and status in ('valid','used');
    select coalesce(sum(quantity),0) into v_reserved from public.event_ticket_orders
      where ticket_type_id=v_order.ticket_type_id and id<>v_order.id
        and status='pending' and expires_at>now();
    if v_type.quantity is not null and v_sold+v_reserved+v_order.quantity>v_type.quantity then
      v_reason := 'Ticket inventory was taken by other valid reservations before this payment completed';
    end if;
  end if;

  if v_reason is not null then
    update public.event_ticket_orders set status='refund_required',paystack_transaction_id=p_transaction_id
      where id=v_order.id;
    insert into public.event_payment_recoveries(
      order_reference,payment_kind,paystack_transaction_id,amount_subunits,reason,refund_reference
    ) values (
      p_reference,'event_ticket',p_transaction_id,v_order.total_amount_subunits,v_reason,
      'chuka-refund-'||substr(md5(p_reference),1,32)
    ) on conflict(order_reference) do nothing;
    return jsonb_build_object('success',false,'refund_required',true,'reason',v_reason,'order_id',v_order.id);
  end if;

  for v_item in select * from jsonb_array_elements(p_tickets) loop
    insert into public.event_tickets(
      order_id,event_id,ticket_type_id,buyer_user_id,attendee_name,attendee_email,attendee_phone,
      ticket_code,qr_token_hash,qr_token_ciphertext,amount_paid_kes,platform_commission_kes,paystack_fee_kes,status
    ) values (
      v_order.id,v_order.event_id,v_order.ticket_type_id,v_order.buyer_user_id,v_order.attendee_name,
      v_order.attendee_email,v_order.attendee_phone,v_item->>'ticket_code',v_item->>'qr_token_hash',
      v_item->>'qr_token_ciphertext',v_order.unit_price_kes,
      v_order.platform_commission_subunits::numeric/100/v_order.quantity,0,'valid'
    );
    v_count:=v_count+1;
  end loop;
  update public.event_ticket_orders set status='paid',paystack_transaction_id=p_transaction_id,paid_at=now()
    where id=v_order.id;
  return jsonb_build_object('success',true,'already_completed',false,'order_id',v_order.id,'tickets_issued',v_count);
end $$;
revoke all on function public.complete_event_ticket_order(text,bigint,jsonb) from public,anon,authenticated;
grant execute on function public.complete_event_ticket_order(text,bigint,jsonb) to service_role;

-- Store payment/refund lifecycle separately from ticket inventory and membership records.
create or replace function public.set_event_payment_refund_status(
  p_order_reference text, p_status text, p_refund_id bigint default null, p_error text default null
) returns jsonb language plpgsql security definer set search_path=public
as $$
declare v_recovery public.event_payment_recoveries;
begin
  if p_status not in ('initiating','pending','processing','needs_attention','processed','failed','initiation_failed')
    then raise exception 'Invalid refund status'; end if;
  select * into v_recovery from public.event_payment_recoveries
    where order_reference=p_order_reference for update;
  if not found then raise exception 'Payment recovery record not found'; end if;
  -- Paystack can retry or deliver notifications out of order. Never downgrade a final
  -- refund state because an older pending/processing webhook arrived later.
  if v_recovery.status='processed' and p_status<>'processed' then
    return jsonb_build_object('success',true,'status',v_recovery.status,'ignored_stale_event',true);
  end if;
  if v_recovery.status='failed' and p_status not in ('failed','processed') then
    return jsonb_build_object('success',true,'status',v_recovery.status,'ignored_stale_event',true);
  end if;
  if (case p_status when 'initiation_failed' then 0 when 'initiating' then 1 when 'pending' then 2 when 'processing' then 3 when 'needs_attention' then 3 when 'failed' then 4 when 'processed' then 5 else -1 end)
     < (case v_recovery.status when 'required' then 0 when 'initiation_failed' then 0 when 'initiating' then 1 when 'pending' then 2 when 'processing' then 3 when 'needs_attention' then 3 when 'failed' then 4 when 'processed' then 5 else -1 end) then
    return jsonb_build_object('success',true,'status',v_recovery.status,'ignored_stale_event',true);
  end if;
  update public.event_payment_recoveries set status=p_status,
    paystack_refund_id=coalesce(p_refund_id,paystack_refund_id),
    last_error=p_error,updated_at=now(),
    processed_at=case when p_status='processed' then now() else processed_at end
    where order_reference=p_order_reference returning * into v_recovery;

  if v_recovery.payment_kind='event_ticket' then
    update public.event_ticket_orders set status=case
      when p_status in ('initiating','pending','processing','needs_attention') then 'refund_pending'
      when p_status='processed' then 'refunded'
      when p_status in ('failed','initiation_failed') then 'refund_failed'
      else status end where reference=p_order_reference;
  else
    update public.event_activation_orders set status=case
      when p_status in ('initiating','pending','processing','needs_attention') then 'refund_pending'
      when p_status='processed' then 'refunded'
      when p_status in ('failed','initiation_failed') then 'refund_failed'
      else status end where reference=p_order_reference;
  end if;
  return jsonb_build_object('success',true,'status',p_status,'payment_kind',v_recovery.payment_kind);
end $$;
revoke all on function public.set_event_payment_refund_status(text,text,bigint,text) from public,anon,authenticated;
grant execute on function public.set_event_payment_refund_status(text,text,bigint,text) to service_role;
