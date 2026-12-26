-- Hostel cover images and shared room-type media.
alter table public.hostel_listings add column if not exists cover_image_url text;

create table if not exists public.hostel_room_type_media (
  id uuid primary key default gen_random_uuid(),
  hostel_id uuid not null references public.hostel_listings(id) on delete cascade,
  room_type text not null check (room_type in ('Single room','Two bed room','Bedsitter','One bedroom')),
  photos text[] not null default '{}',
  video_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(hostel_id, room_type)
);
alter table public.hostel_room_type_media enable row level security;
grant select, insert, update, delete on public.hostel_room_type_media to anon, authenticated;

create policy hostel_room_type_media_read on public.hostel_room_type_media
for select to anon, authenticated using (
  exists(select 1 from public.hostel_listings h where h.id=hostel_id
    and (h.listing_status='published' or h.landlord_user_id=auth.jwt()->>'sub'))
);
create policy hostel_room_type_media_insert on public.hostel_room_type_media
for insert to anon, authenticated with check (exists(
  select 1 from public.hostel_listings h join public.landlord_applications a on a.user_id=h.landlord_user_id
  where h.id=hostel_id and h.landlord_user_id=auth.jwt()->>'sub' and a.status='approved'
));
create policy hostel_room_type_media_update on public.hostel_room_type_media
for update to anon, authenticated using (exists(
  select 1 from public.hostel_listings h join public.landlord_applications a on a.user_id=h.landlord_user_id
  where h.id=hostel_id and h.landlord_user_id=auth.jwt()->>'sub' and a.status='approved'
)) with check (exists(
  select 1 from public.hostel_listings h join public.landlord_applications a on a.user_id=h.landlord_user_id
  where h.id=hostel_id and h.landlord_user_id=auth.jwt()->>'sub' and a.status='approved'
));
create policy hostel_room_type_media_delete on public.hostel_room_type_media
for delete to anon, authenticated using (exists(
  select 1 from public.hostel_listings h join public.landlord_applications a on a.user_id=h.landlord_user_id
  where h.id=hostel_id and h.landlord_user_id=auth.jwt()->>'sub' and a.status='approved'
));

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('hostel-media','hostel-media',true,52428800,array['image/jpeg','image/png','image/webp','video/mp4','video/webm','video/quicktime'])
on conflict (id) do update set public=true,file_size_limit=52428800,allowed_mime_types=excluded.allowed_mime_types;

create policy hostel_media_public_read on storage.objects for select to anon, authenticated using (bucket_id='hostel-media');
