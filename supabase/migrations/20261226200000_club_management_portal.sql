-- Club management portal: leadership uniqueness and member-controlled directory visibility.
drop policy if exists club_members_visibility_update on public.club_members;
create policy club_members_visibility_update on public.club_members
  for update to authenticated
  using (user_id=(select auth.jwt()->>'sub') and membership_status='active')
  with check (user_id=(select auth.jwt()->>'sub') and membership_status='active');
revoke update on public.club_members from authenticated;
grant update(show_in_public_directory) on public.club_members to authenticated;

create unique index if not exists club_leadership_one_active_record_per_user_idx
  on public.club_leadership(club_id,user_id) where active=true;
create index if not exists club_members_club_status_joined_idx
  on public.club_members(club_id,membership_status,joined_at desc);
