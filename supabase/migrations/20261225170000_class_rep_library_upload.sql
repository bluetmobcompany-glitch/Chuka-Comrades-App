-- Permit verified class representatives to publish their own library uploads directly.
drop policy if exists "class_resources_rep_upload_approved" on public.class_resources;
create policy "class_resources_rep_upload_approved"
on public.class_resources
for insert
to authenticated
with check (
  uploader_id = (select auth.jwt() ->> 'sub')
  and status = 'approved'
  and reviewed_by = (select auth.jwt() ->> 'sub')
  and reviewed_at is not null
  and private.is_class_rep(faculty, course, year, semester)
);
