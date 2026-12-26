-- Firebase ID tokens are accepted by the Supabase gateway but do not carry a Postgres role claim.
-- Such requests execute with the anon database role. Permit that role only where the signed
-- Firebase subject matches an approved landlord; an anon API key alone has no matching sub.
grant usage on schema private to anon, authenticated;
grant execute on function private.is_current_user_approved_landlord() to anon, authenticated;

grant select, insert, update, delete on public.hostel_listings to anon, authenticated;
grant select, insert, update, delete on public.hostel_rooms to anon, authenticated;
grant select, insert, update, delete on public.landlord_payment_instructions to anon, authenticated;
grant select, update on public.hostel_student_requests to anon, authenticated;

drop policy if exists hostel_listings_owner_read on public.hostel_listings;
create policy hostel_listings_owner_read on public.hostel_listings for select to anon, authenticated
using (landlord_user_id = (auth.jwt() ->> 'sub'));

drop policy if exists hostel_listings_owner_insert on public.hostel_listings;
create policy hostel_listings_owner_insert on public.hostel_listings for insert to anon, authenticated
with check (landlord_user_id = (auth.jwt() ->> 'sub') and listing_status = 'hidden'
  and (select private.is_current_user_approved_landlord()));

drop policy if exists hostel_listings_owner_update on public.hostel_listings;
create policy hostel_listings_owner_update on public.hostel_listings for update to anon, authenticated
using (landlord_user_id = (auth.jwt() ->> 'sub') and (select private.is_current_user_approved_landlord()))
with check (landlord_user_id = (auth.jwt() ->> 'sub') and (select private.is_current_user_approved_landlord())
  and (listing_status = 'hidden' or exists (
    select 1 from public.hostel_listing_payments p
    where p.listing_id = hostel_listings.id and p.landlord_user_id = hostel_listings.landlord_user_id
      and p.status = 'paid'
      and p.room_count = (select count(*)::integer from public.hostel_rooms r where r.hostel_id = hostel_listings.id)
  )));

drop policy if exists hostel_listings_owner_delete on public.hostel_listings;
create policy hostel_listings_owner_delete on public.hostel_listings for delete to anon, authenticated
using (landlord_user_id = (auth.jwt() ->> 'sub') and (select private.is_current_user_approved_landlord()));

drop policy if exists hostel_rooms_owner_read on public.hostel_rooms;
create policy hostel_rooms_owner_read on public.hostel_rooms for select to anon, authenticated
using (exists (select 1 from public.hostel_listings h where h.id=hostel_rooms.hostel_id and h.landlord_user_id=(auth.jwt()->>'sub')));

drop policy if exists hostel_rooms_owner_insert on public.hostel_rooms;
create policy hostel_rooms_owner_insert on public.hostel_rooms for insert to anon, authenticated
with check ((select private.is_current_user_approved_landlord()) and exists (
  select 1 from public.hostel_listings h where h.id=hostel_rooms.hostel_id
    and h.landlord_user_id=(auth.jwt()->>'sub') and h.listing_status='hidden'
));

drop policy if exists hostel_rooms_owner_update on public.hostel_rooms;
create policy hostel_rooms_owner_update on public.hostel_rooms for update to anon, authenticated
using ((select private.is_current_user_approved_landlord()) and exists (
  select 1 from public.hostel_listings h where h.id=hostel_rooms.hostel_id and h.landlord_user_id=(auth.jwt()->>'sub')
))
with check ((select private.is_current_user_approved_landlord()) and exists (
  select 1 from public.hostel_listings h where h.id=hostel_rooms.hostel_id and h.landlord_user_id=(auth.jwt()->>'sub')
));

drop policy if exists hostel_rooms_owner_delete on public.hostel_rooms;
create policy hostel_rooms_owner_delete on public.hostel_rooms for delete to anon, authenticated
using ((select private.is_current_user_approved_landlord()) and exists (
  select 1 from public.hostel_listings h where h.id=hostel_rooms.hostel_id and h.landlord_user_id=(auth.jwt()->>'sub')
));

drop policy if exists landlord_payment_owner_all on public.landlord_payment_instructions;
create policy landlord_payment_owner_all on public.landlord_payment_instructions for all to anon, authenticated
using (landlord_user_id=(auth.jwt()->>'sub') and (select private.is_current_user_approved_landlord()))
with check (landlord_user_id=(auth.jwt()->>'sub') and (select private.is_current_user_approved_landlord()));

drop policy if exists hostel_requests_landlord_read on public.hostel_student_requests;
create policy hostel_requests_landlord_read on public.hostel_student_requests for select to anon, authenticated
using (landlord_user_id=(auth.jwt()->>'sub'));

drop policy if exists hostel_requests_landlord_update on public.hostel_student_requests;
create policy hostel_requests_landlord_update on public.hostel_student_requests for update to anon, authenticated
using (landlord_user_id=(auth.jwt()->>'sub'))
with check (landlord_user_id=(auth.jwt()->>'sub'));
