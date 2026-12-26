-- Approved landlords can upload media only inside their own UID folder.
create policy hostel_media_owner_upload on storage.objects for insert to anon, authenticated
with check (bucket_id='hostel-media' and (storage.foldername(name))[1]=auth.jwt()->>'sub'
  and exists(select 1 from public.landlord_applications a where a.user_id=auth.jwt()->>'sub' and a.status='approved'));
create policy hostel_media_owner_update on storage.objects for update to anon, authenticated
using (bucket_id='hostel-media' and (storage.foldername(name))[1]=auth.jwt()->>'sub'
  and exists(select 1 from public.landlord_applications a where a.user_id=auth.jwt()->>'sub' and a.status='approved'))
with check (bucket_id='hostel-media' and (storage.foldername(name))[1]=auth.jwt()->>'sub'
  and exists(select 1 from public.landlord_applications a where a.user_id=auth.jwt()->>'sub' and a.status='approved'));
create policy hostel_media_owner_delete on storage.objects for delete to anon, authenticated
using (bucket_id='hostel-media' and (storage.foldername(name))[1]=auth.jwt()->>'sub'
  and exists(select 1 from public.landlord_applications a where a.user_id=auth.jwt()->>'sub' and a.status='approved'));
