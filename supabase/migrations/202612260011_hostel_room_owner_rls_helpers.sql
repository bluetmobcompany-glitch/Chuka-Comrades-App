-- Avoid cross-table RLS visibility problems when a Firebase token is mapped to the anon DB role.
-- These SECURITY DEFINER predicates only return true for the signed-in, approved landlord.
create or replace function private.is_current_user_owner_of_hidden_hostel(p_hostel_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.hostel_listings h
    where h.id = p_hostel_id
      and h.landlord_user_id = (select auth.jwt() ->> 'sub')
      and h.listing_status = 'hidden'
  );
$$;

create or replace function private.is_current_user_owner_of_hostel(p_hostel_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.hostel_listings h
    where h.id = p_hostel_id
      and h.landlord_user_id = (select auth.jwt() ->> 'sub')
  );
$$;

revoke all on function private.is_current_user_owner_of_hidden_hostel(uuid) from public;
revoke all on function private.is_current_user_owner_of_hostel(uuid) from public;
grant usage on schema private to anon, authenticated;
grant execute on function private.is_current_user_owner_of_hidden_hostel(uuid) to anon, authenticated;
grant execute on function private.is_current_user_owner_of_hostel(uuid) to anon, authenticated;

drop policy if exists hostel_rooms_owner_read on public.hostel_rooms;
create policy hostel_rooms_owner_read on public.hostel_rooms for select to anon, authenticated
using ((select private.is_current_user_owner_of_hostel(hostel_id)));

drop policy if exists hostel_rooms_owner_insert on public.hostel_rooms;
create policy hostel_rooms_owner_insert on public.hostel_rooms for insert to anon, authenticated
with check ((select private.is_current_user_approved_landlord())
  and (select private.is_current_user_owner_of_hidden_hostel(hostel_id)));

drop policy if exists hostel_rooms_owner_update on public.hostel_rooms;
create policy hostel_rooms_owner_update on public.hostel_rooms for update to anon, authenticated
using ((select private.is_current_user_approved_landlord())
  and (select private.is_current_user_owner_of_hostel(hostel_id)))
with check ((select private.is_current_user_approved_landlord())
  and (select private.is_current_user_owner_of_hostel(hostel_id)));

drop policy if exists hostel_rooms_owner_delete on public.hostel_rooms;
create policy hostel_rooms_owner_delete on public.hostel_rooms for delete to anon, authenticated
using ((select private.is_current_user_approved_landlord())
  and (select private.is_current_user_owner_of_hostel(hostel_id)));
