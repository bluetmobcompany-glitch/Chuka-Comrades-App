-- Public profile cards are served by the Edge Function, which returns only display name and photo.
-- Do not grant direct anonymous table access: Firebase UIDs and membership metadata stay private.
revoke select on public.club_members, public.club_leadership from anon;
