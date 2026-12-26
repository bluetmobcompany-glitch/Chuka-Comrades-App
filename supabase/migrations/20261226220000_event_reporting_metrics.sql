-- Accurate organiser reporting independent of PostgREST page limits.
create or replace function public.event_ticket_metrics(p_event_id uuid,p_organiser_id text)
returns jsonb language plpgsql security definer set search_path=public
as $$
declare
  v_event public.events;
  v_valid bigint;
  v_used bigint;
  v_sales numeric;
  v_orders bigint;
  v_refunds bigint;
  v_types bigint;
begin
  select * into v_event from public.events where id=p_event_id;
  if not found or v_event.organiser_id<>p_organiser_id then
    raise exception 'Not authorised to view this event';
  end if;
  select count(*) filter(where status in ('valid','used')),
         count(*) filter(where status='used'),
         coalesce(sum(amount_paid_kes) filter(where status in ('valid','used')),0)
    into v_valid,v_used,v_sales
    from public.event_tickets where event_id=p_event_id;
  select count(*) into v_orders from public.event_ticket_orders where event_id=p_event_id and status='paid';
  select count(*) into v_refunds from public.event_ticket_orders where event_id=p_event_id and status in ('refund_pending','refunded','refund_failed','refund_required');
  select count(*) into v_types from public.event_ticket_types where event_id=p_event_id;
  return jsonb_build_object('valid_tickets',v_valid,'checked_in',v_used,'recorded_sales_kes',v_sales,
    'paid_orders',v_orders,'refund_cases',v_refunds,'ticket_types',v_types);
end $$;
revoke all on function public.event_ticket_metrics(uuid,text) from public,anon,authenticated;
grant execute on function public.event_ticket_metrics(uuid,text) to service_role;
