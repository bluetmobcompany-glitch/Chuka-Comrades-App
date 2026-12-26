-- Allow an authenticated landlord to read only their own verification application.
-- Listing and room insert policies depend on checking that this row is approved.
grant select on table public.landlord_applications to authenticated;

drop policy if exists landlord_applications_owner_read on public.landlord_applications;
create policy landlord_applications_owner_read
on public.landlord_applications
for select
to authenticated
using (user_id = (auth.jwt() ->> 'sub'));
