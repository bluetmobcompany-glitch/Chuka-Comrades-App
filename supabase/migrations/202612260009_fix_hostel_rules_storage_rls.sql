-- Use a narrowly scoped SECURITY DEFINER helper for Storage's approval check.
-- This avoids evaluating landlord_applications RLS from the storage.objects policy.
create or replace function private.is_current_user_approved_landlord()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.landlord_applications la
    where la.user_id = (select auth.jwt() ->> 'sub')
      and la.status = 'approved'
  );
$$;

revoke all on function private.is_current_user_approved_landlord() from public, anon;
grant usage on schema private to authenticated;
grant execute on function private.is_current_user_approved_landlord() to authenticated;

drop policy if exists "Approved landlords upload house rules documents" on storage.objects;
create policy "Approved landlords upload house rules documents"
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'hostel-house-rules'
  and (storage.foldername(name))[1] = (select auth.jwt() ->> 'sub')
  and (select private.is_current_user_approved_landlord())
);

drop policy if exists "Approved landlords delete own house rules documents" on storage.objects;
create policy "Approved landlords delete own house rules documents"
on storage.objects
for delete
to authenticated
using (
  bucket_id = 'hostel-house-rules'
  and (storage.foldername(name))[1] = (select auth.jwt() ->> 'sub')
  and (select private.is_current_user_approved_landlord())
);
