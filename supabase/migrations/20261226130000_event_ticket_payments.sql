-- Event ticket checkout, organiser Paystack subaccounts and idempotent issuance.
create table if not exists public.event_organiser_payouts (
  id uuid primary key default gen_random_uuid(),
  organiser_id text not null unique,
  business_name text not null,
  paystack_subaccount_code text not null unique,
  bank_name text,
  account_last4 text,
  status text not null default 'active' check (status in ('active','disabled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.event_ticket_orders (
  id uuid primary key default gen_random_uuid(),
  reference text not null unique,
  event_id uuid not null references public.events(id),
  ticket_type_id uuid not null references public.event_ticket_types(id),
  buyer_user_id text not null,
  attendee_name text not null,
  attendee_email text not null,
  attendee_phone text,
  quantity integer not null check (quantity between 1 and 10),
  unit_price_kes numeric(12,2) not null,
  total_amount_subunits bigint not null check (total_amount_subunits > 0),
  platform_commission_subunits bigint not null check (platform_commission_subunits >= 0),
  currency text not null default 'KES',
  status text not null default 'pending' check (status in ('pending','paid','failed','expired')),
  expires_at timestamptz not null default (now() + interval '30 minutes'),
  paystack_transaction_id bigint,
  paid_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists event_ticket_orders_stock_idx on public.event_ticket_orders(ticket_type_id,status,expires_at);
create index if not exists event_ticket_orders_buyer_idx on public.event_ticket_orders(buyer_user_id,created_at desc);

alter table public.event_organiser_payouts enable row level security;
alter table public.event_ticket_orders enable row level security;
revoke all on public.event_organiser_payouts,public.event_ticket_orders from anon,authenticated;
grant select on public.event_organiser_payouts to authenticated;
grant select on public.event_ticket_orders to authenticated;
create policy event_payout_owner_read on public.event_organiser_payouts for select to authenticated using (organiser_id=(select auth.jwt()->>'sub'));
create policy event_order_buyer_read on public.event_ticket_orders for select to authenticated using (buyer_user_id=(select auth.jwt()->>'sub'));
create policy event_order_organiser_read on public.event_ticket_orders for select to authenticated using (exists(select 1 from public.events e where e.id=event_id and e.organiser_id=(select auth.jwt()->>'sub')));

create or replace function public.create_event_ticket_order(
  p_reference text,p_event_id uuid,p_ticket_type_id uuid,p_buyer_user_id text,
  p_attendee_name text,p_attendee_email text,p_attendee_phone text,p_quantity integer
) returns public.event_ticket_orders
language plpgsql security definer set search_path=public
as $$
declare v_type public.event_ticket_types; v_event public.events; v_sold bigint; v_reserved bigint; v_order public.event_ticket_orders; v_total bigint; v_commission bigint;
begin
  if p_quantity < 1 or p_quantity > 10 then raise exception 'Ticket quantity must be between 1 and 10'; end if;
  select * into v_event from public.events where id=p_event_id and status='published' and visibility='public' and entry_mode='paid';
  if not found then raise exception 'This event is not available for ticket sales'; end if;
  select * into v_type from public.event_ticket_types where id=p_ticket_type_id and event_id=p_event_id for update;
  if not found then raise exception 'Ticket type not found'; end if;
  if v_type.price_kes <= 0 then raise exception 'Ticket price is invalid'; end if;
  if v_type.sales_start is not null and now()<v_type.sales_start then raise exception 'Ticket sales have not started'; end if;
  if v_type.sales_end is not null and now()>v_type.sales_end then raise exception 'Ticket sales have ended'; end if;
  select count(*) into v_sold from public.event_tickets where ticket_type_id=p_ticket_type_id and status in ('valid','used');
  select coalesce(sum(quantity),0) into v_reserved from public.event_ticket_orders where ticket_type_id=p_ticket_type_id and (status='paid' or (status='pending' and expires_at>now()));
  if v_type.quantity is not null and v_sold+v_reserved+p_quantity>v_type.quantity then raise exception 'Not enough tickets remaining'; end if;
  v_total := round(v_type.price_kes*100*p_quantity)::bigint;
  v_commission := round(v_total*0.05)::bigint;
  insert into public.event_ticket_orders(reference,event_id,ticket_type_id,buyer_user_id,attendee_name,attendee_email,attendee_phone,quantity,unit_price_kes,total_amount_subunits,platform_commission_subunits)
  values(p_reference,p_event_id,p_ticket_type_id,p_buyer_user_id,trim(p_attendee_name),lower(trim(p_attendee_email)),nullif(trim(p_attendee_phone),''),p_quantity,v_type.price_kes,v_total,v_commission)
  returning * into v_order;
  return v_order;
end $$;
revoke all on function public.create_event_ticket_order(text,uuid,uuid,text,text,text,text,integer) from public,anon,authenticated;
grant execute on function public.create_event_ticket_order(text,uuid,uuid,text,text,text,text,integer) to service_role;

create or replace function public.complete_event_ticket_order(p_reference text,p_transaction_id bigint,p_tickets jsonb)
returns jsonb language plpgsql security definer set search_path=public
as $$
declare v_order public.event_ticket_orders; v_item jsonb; v_count integer:=0;
begin
  select * into v_order from public.event_ticket_orders where reference=p_reference for update;
  if not found then raise exception 'Ticket order not found'; end if;
  if v_order.status='paid' then
    return jsonb_build_object('success',true,'already_completed',true,'order_id',v_order.id);
  end if;
  if v_order.status<>'pending' or v_order.expires_at<now() then raise exception 'Ticket order is no longer payable'; end if;
  if jsonb_typeof(p_tickets)<>'array' or jsonb_array_length(p_tickets)<>v_order.quantity then raise exception 'Ticket payload does not match order quantity'; end if;
  for v_item in select * from jsonb_array_elements(p_tickets) loop
    insert into public.event_tickets(event_id,ticket_type_id,buyer_user_id,attendee_name,attendee_email,attendee_phone,ticket_code,qr_token_hash,amount_paid_kes,platform_commission_kes,paystack_fee_kes,status)
    values(v_order.event_id,v_order.ticket_type_id,v_order.buyer_user_id,v_order.attendee_name,v_order.attendee_email,v_order.attendee_phone,
      v_item->>'ticket_code',v_item->>'qr_token_hash',v_order.unit_price_kes,v_order.platform_commission_subunits::numeric/100/v_order.quantity,0,'valid');
    v_count:=v_count+1;
  end loop;
  update public.event_ticket_orders set status='paid',paystack_transaction_id=p_transaction_id,paid_at=now() where id=v_order.id;
  return jsonb_build_object('success',true,'already_completed',false,'order_id',v_order.id,'tickets_issued',v_count);
end $$;
revoke all on function public.complete_event_ticket_order(text,bigint,jsonb) from public,anon,authenticated;
grant execute on function public.complete_event_ticket_order(text,bigint,jsonb) to service_role;

-- Keep QR secrets recoverable only by the payment Edge Function, encrypted at rest.
alter table public.event_tickets add column if not exists order_id uuid references public.event_ticket_orders(id);
alter table public.event_tickets add column if not exists qr_token_ciphertext text;
create index if not exists event_tickets_order_idx on public.event_tickets(order_id);

create or replace function public.complete_event_ticket_order(p_reference text,p_transaction_id bigint,p_tickets jsonb)
returns jsonb language plpgsql security definer set search_path=public
as $$
declare v_order public.event_ticket_orders; v_item jsonb; v_count integer:=0;
begin
  select * into v_order from public.event_ticket_orders where reference=p_reference for update;
  if not found then raise exception 'Ticket order not found'; end if;
  if v_order.status='paid' then return jsonb_build_object('success',true,'already_completed',true,'order_id',v_order.id); end if;
  if v_order.status<>'pending' or v_order.expires_at<now() then raise exception 'Ticket order is no longer payable'; end if;
  if jsonb_typeof(p_tickets)<>'array' or jsonb_array_length(p_tickets)<>v_order.quantity then raise exception 'Ticket payload does not match order quantity'; end if;
  for v_item in select * from jsonb_array_elements(p_tickets) loop
    insert into public.event_tickets(order_id,event_id,ticket_type_id,buyer_user_id,attendee_name,attendee_email,attendee_phone,ticket_code,qr_token_hash,qr_token_ciphertext,amount_paid_kes,platform_commission_kes,paystack_fee_kes,status)
    values(v_order.id,v_order.event_id,v_order.ticket_type_id,v_order.buyer_user_id,v_order.attendee_name,v_order.attendee_email,v_order.attendee_phone,
      v_item->>'ticket_code',v_item->>'qr_token_hash',v_item->>'qr_token_ciphertext',v_order.unit_price_kes,v_order.platform_commission_subunits::numeric/100/v_order.quantity,0,'valid');
    v_count:=v_count+1;
  end loop;
  update public.event_ticket_orders set status='paid',paystack_transaction_id=p_transaction_id,paid_at=now() where id=v_order.id;
  return jsonb_build_object('success',true,'already_completed',false,'order_id',v_order.id,'tickets_issued',v_count);
end $$;
