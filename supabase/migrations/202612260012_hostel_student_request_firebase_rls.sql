-- Firebase tokens without a Postgres role claim are mapped to the anon DB role.
-- Allow student request creation only when the signed Firebase UID is the student on the request,
-- and the referenced property/room is currently published/available.
grant select, insert, update on public.hostel_student_requests to anon, authenticated;
drop policy if exists hostel_requests_student_insert on public.hostel_student_requests;
create policy hostel_requests_student_insert on public.hostel_student_requests
for insert to anon, authenticated
with check (
  student_user_id = (auth.jwt() ->> 'sub')
  and exists (
    select 1 from public.hostel_listings h
    where h.id = hostel_student_requests.hostel_id
      and h.landlord_user_id = hostel_student_requests.landlord_user_id
      and h.listing_status = 'published'
  )
  and (
    room_id is null
    or exists (
      select 1 from public.hostel_rooms r
      where r.id = hostel_student_requests.room_id
        and r.hostel_id = hostel_student_requests.hostel_id
        and r.availability_status = 'available'
    )
  )
);