create or replace function private.get_my_hostel_roommate_stay()
returns table(
 occupant_id uuid,
 hostel_name text,
 area text,
 address text,
 room_number text,
 room_type text,
 rent_kes integer,
 rent_period text,
 cover_image_url text,
 google_maps_url text,
 primary_tenant_name text,
 landlord_name text,
 landlord_whatsapp text,
 landlord_phone text
)
language sql security definer set search_path=''
as $$
 select o.id,h.name,h.area,h.address,r.room_number,r.room_type,r.rent_kes,r.rent_period,
        h.cover_image_url,h.google_maps_url,t.student_name,
        coalesce(nullif(lp.display_name,''),'Hostel landlord'),
        coalesce(nullif(lp.whatsapp,''),nullif(lp.phone,'')),lp.phone
 from public.hostel_roommate_occupants o
 join public.hostel_tenancies t on t.id=o.tenancy_id and t.status='active'
 join public.hostel_listings h on h.id=t.hostel_id
 join public.hostel_rooms r on r.id=t.room_id
 left join public.profiles lp on lp.id=t.landlord_user_id
 where o.student_user_id=auth.jwt()->>'sub'
   and private.has_active_hostel_subscription()
 order by o.created_at desc;
$$;
create or replace function public.get_my_hostel_roommate_stay()
returns table(
 occupant_id uuid,hostel_name text,area text,address text,room_number text,room_type text,
 rent_kes integer,rent_period text,cover_image_url text,google_maps_url text,
 primary_tenant_name text,landlord_name text,landlord_whatsapp text,landlord_phone text
)
language sql security invoker set search_path=''
as $$ select * from private.get_my_hostel_roommate_stay(); $$;
revoke all on function private.get_my_hostel_roommate_stay() from public,anon,authenticated;
grant execute on function private.get_my_hostel_roommate_stay() to anon,authenticated;
revoke all on function public.get_my_hostel_roommate_stay() from public;
grant execute on function public.get_my_hostel_roommate_stay() to anon,authenticated;
