-- KSh 200 activation payments for non-ticketed events.
create table if not exists public.event_activation_orders (
 id uuid primary key default gen_random_uuid(),
 reference text not null unique,
 event_id uuid not null unique references public.events(id) on delete cascade,
 organiser_id text not null,
 amount_subunits bigint not null default 20000 check(amount_subunits=20000),
 authorization_url text,
 currency text not null default 'KES' check(currency='KES'),
 status text not null default 'pending' check(status in ('pending','paid','failed','expired')),
 expires_at timestamptz not null default (now()+interval '30 minutes'),
 paystack_transaction_id bigint,
 paid_at timestamptz,
 created_at timestamptz not null default now()
);
create index if not exists event_activation_orders_owner_idx on public.event_activation_orders(organiser_id,created_at desc);
alter table public.event_activation_orders enable row level security;
revoke all on public.event_activation_orders from anon,authenticated;
grant select on public.event_activation_orders to authenticated;
create policy event_activation_order_owner_read on public.event_activation_orders for select to authenticated using(organiser_id=(select auth.jwt()->>'sub'));

create or replace function public.create_event_activation_order(p_reference text,p_event_id uuid,p_organiser_id text)
returns public.event_activation_orders
language plpgsql security definer set search_path=public
as $$
declare v_event public.events; v_order public.event_activation_orders;
begin
 select * into v_event from public.events where id=p_event_id for update;
 if not found or v_event.organiser_id<>p_organiser_id or v_event.entry_mode<>'free' then raise exception 'Event is not eligible for activation'; end if;
 if v_event.status='published' then raise exception 'Event is already published'; end if;
 if v_event.status<>'activation_pending' then raise exception 'Event is not awaiting activation'; end if;
 select * into v_order from public.event_activation_orders where event_id=p_event_id for update;
 if found then
  if v_order.status='paid' then return v_order; end if;
  if v_order.status='pending' and v_order.expires_at>now() then return v_order; end if;
  update public.event_activation_orders set reference=p_reference,status='pending',expires_at=now()+interval '30 minutes',paystack_transaction_id=null,paid_at=null where id=v_order.id returning * into v_order;
  return v_order;
 end if;
 insert into public.event_activation_orders(reference,event_id,organiser_id) values(p_reference,p_event_id,p_organiser_id) returning * into v_order;
 return v_order;
end $$;
revoke all on function public.create_event_activation_order(text,uuid,text) from public,anon,authenticated;
grant execute on function public.create_event_activation_order(text,uuid,text) to service_role;

create or replace function public.complete_event_activation_order(p_reference text,p_transaction_id bigint)
returns jsonb language plpgsql security definer set search_path=public
as $$
declare v_order public.event_activation_orders; v_event public.events;
begin
 select * into v_order from public.event_activation_orders where reference=p_reference for update;
 if not found then raise exception 'Activation order not found'; end if;
 if v_order.status='paid' then return jsonb_build_object('success',true,'already_completed',true,'event_id',v_order.event_id); end if;
 if v_order.status<>'pending' or v_order.expires_at<now() then raise exception 'Activation order is no longer payable'; end if;
 select * into v_event from public.events where id=v_order.event_id for update;
 if not found or v_event.organiser_id<>v_order.organiser_id or v_event.entry_mode<>'free' or v_event.status<>'activation_pending' then raise exception 'Event activation is invalid'; end if;
 update public.event_activation_orders set status='paid',paystack_transaction_id=p_transaction_id,paid_at=now() where id=v_order.id;
 update public.events set status='published',activation_payment_reference=p_reference,updated_at=now() where id=v_order.event_id and status='activation_pending';
 return jsonb_build_object('success',true,'already_completed',false,'event_id',v_order.event_id);
end $$;
revoke all on function public.complete_event_activation_order(text,bigint) from public,anon,authenticated;
grant execute on function public.complete_event_activation_order(text,bigint) to service_role;
