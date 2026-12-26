-- Permit organisers to edit activated free events without letting them self-publish.
drop policy if exists events_owner_update on public.events;
create policy events_owner_update on public.events
  for update to authenticated
  using (organiser_id=(select auth.jwt()->>'sub'))
  with check (
    organiser_id=(select auth.jwt()->>'sub')
    and (
      entry_mode='paid'
      or status<>'published'
      or exists(
        select 1 from public.event_activation_orders a
        where a.event_id=events.id and a.organiser_id=events.organiser_id and a.status='paid'
      )
    )
  );
