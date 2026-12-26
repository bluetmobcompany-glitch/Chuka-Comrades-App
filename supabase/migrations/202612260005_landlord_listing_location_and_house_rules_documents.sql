alter table public.hostel_listings
  add column if not exists included_in_rent text not null default '',
  add column if not exists house_rules_document_url text;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('hostel-house-rules', 'hostel-house-rules', true, 10485760,
  array['application/pdf','application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document'])
on conflict (id) do update set public=excluded.public, file_size_limit=excluded.file_size_limit, allowed_mime_types=excluded.allowed_mime_types;

drop policy if exists "Approved landlords upload house rules documents" on storage.objects;
create policy "Approved landlords upload house rules documents"
on storage.objects for insert to authenticated
with check (
  bucket_id='hostel-house-rules'
  and (storage.foldername(name))[1]=(select auth.jwt()->>'sub')
  and exists (select 1 from public.landlord_applications la
    where la.user_id=(select auth.jwt()->>'sub') and la.status='approved')
);

drop policy if exists "Approved landlords delete own house rules documents" on storage.objects;
create policy "Approved landlords delete own house rules documents"
on storage.objects for delete to authenticated
using (bucket_id='hostel-house-rules' and (storage.foldername(name))[1]=(select auth.jwt()->>'sub'));
