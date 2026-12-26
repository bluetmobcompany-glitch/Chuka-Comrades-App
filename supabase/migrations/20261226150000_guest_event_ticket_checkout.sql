-- Guest checkout: ticket buyers do not need a Chuka Comrades account.
alter table public.event_ticket_orders
  alter column buyer_user_id drop not null;

create index if not exists event_ticket_orders_guest_lookup_idx
  on public.event_ticket_orders(reference, attendee_email)
  where buyer_user_id is null;

-- Guest orders are accessible only through the payment Edge Function using
-- the high-entropy order reference plus the purchase email. No anon table
-- grants or direct guest RLS access are added.
