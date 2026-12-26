-- Public club pages expose only the opt-in member directory and active leadership.
-- Row-level policies restrict the rows to active, public, opted-in records.
grant select on public.club_members to anon;
grant select on public.club_leadership to anon;
