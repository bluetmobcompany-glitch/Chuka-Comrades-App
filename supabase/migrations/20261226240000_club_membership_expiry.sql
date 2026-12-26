-- Expired paid memberships must not remain in the public directory or change their visibility.
drop policy if exists club_members_directory_read on public.club_members;
create policy club_members_directory_read on public.club_members
  for select to anon,authenticated
  using (
    membership_status='active'
    and (expires_at is null or expires_at>now())
    and show_in_public_directory=true
    and exists(select 1 from public.clubs c where c.id=club_id and c.is_public=true)
  );

drop policy if exists club_members_visibility_update on public.club_members;
create policy club_members_visibility_update on public.club_members
  for update to authenticated
  using (
    user_id=(select auth.jwt()->>'sub')
    and membership_status='active'
    and (expires_at is null or expires_at>now())
  )
  with check (
    user_id=(select auth.jwt()->>'sub')
    and membership_status='active'
    and (expires_at is null or expires_at>now())
  );
