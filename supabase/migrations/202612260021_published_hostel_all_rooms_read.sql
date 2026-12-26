drop policy if exists hostel_rooms_public_read on public.hostel_rooms;
create policy hostel_rooms_published_read
on public.hostel_rooms
for select
to anon, authenticated
using (
  exists (
    select 1
    from public.hostel_listings h
    where h.id = hostel_rooms.hostel_id
      and h.listing_status = 'published'
  )
);
