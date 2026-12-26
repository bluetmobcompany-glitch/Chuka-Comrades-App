create table if not exists public.landlord_applications (
  id uuid primary key default gen_random_uuid(),
  user_id text not null unique,
  full_name text not null,
  email text not null,
  phone_e164 text not null unique,
  whatsapp_e164 text not null,
  national_id_hash text not null unique,
  selfie_path text not null,
  national_id_front_path text not null,
  national_id_back_path text not null,
  ownership_proof_path text not null,
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected')),
  review_note text,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists landlord_applications_status_created_idx
  on public.landlord_applications(status, created_at desc);

alter table public.landlord_applications enable row level security;
revoke all on public.landlord_applications from anon, authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'landlord-private',
  'landlord-private',
  false,
  10485760,
  array['image/jpeg','image/png','image/webp','application/pdf']
)
on conflict (id) do update set
  public = false,
  file_size_limit = 10485760,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Landlords upload own verification files" on storage.objects;
create policy "Landlords upload own verification files"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'landlord-private'
  and (storage.foldername(name))[1] = (select auth.jwt() ->> 'sub')
);

drop policy if exists "Landlords read own verification files" on storage.objects;
create policy "Landlords read own verification files"
on storage.objects for select to authenticated
using (
  bucket_id = 'landlord-private'
  and (storage.foldername(name))[1] = (select auth.jwt() ->> 'sub')
);

drop policy if exists "Landlords delete own verification files" on storage.objects;
create policy "Landlords delete own verification files"
on storage.objects for delete to authenticated
using (
  bucket_id = 'landlord-private'
  and (storage.foldername(name))[1] = (select auth.jwt() ->> 'sub')
);
