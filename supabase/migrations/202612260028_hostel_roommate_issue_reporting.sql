alter table public.hostel_issues
 add column if not exists reported_by_user_id text,
 add column if not exists reported_by_name text,
 add column if not exists reported_by_phone text;

drop function if exists public.get_my_hostel_roommate_stay();
drop function if exists private.get_my_hostel_roommate_stay();
create function private.get_my_hostel_roommate_stay()
returns table(
 tenancy_id uuid,occupant_id uuid,hostel_name text,area text,address text,
 room_number text,room_type text,rent_kes integer,rent_period text,
 cover_image_url text,google_maps_url text,primary_tenant_name text,
 landlord_name text,landlord_whatsapp text,landlord_phone text
)
language sql security definer set search_path=''
as $$
 select t.id,o.id,h.name,h.area,h.address,r.room_number,r.room_type,r.rent_kes,r.rent_period,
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
create function public.get_my_hostel_roommate_stay()
returns table(
 tenancy_id uuid,occupant_id uuid,hostel_name text,area text,address text,
 room_number text,room_type text,rent_kes integer,rent_period text,
 cover_image_url text,google_maps_url text,primary_tenant_name text,
 landlord_name text,landlord_whatsapp text,landlord_phone text
)
language sql security invoker set search_path=''
as $$ select * from private.get_my_hostel_roommate_stay(); $$;
revoke all on function private.get_my_hostel_roommate_stay() from public,anon,authenticated;
grant execute on function private.get_my_hostel_roommate_stay() to anon,authenticated;
revoke all on function public.get_my_hostel_roommate_stay() from public;
grant execute on function public.get_my_hostel_roommate_stay() to anon,authenticated;

create or replace function private.submit_hostel_roommate_issue(
 p_tenancy_id uuid,p_category text,p_subject text,p_description text
)
returns uuid language plpgsql security definer set search_path=''
as $$
declare
 v_uid text:=auth.jwt()->>'sub';
 v_t public.hostel_tenancies%rowtype;
 v_name text;
 v_phone text;
 v_issue_id uuid;
begin
 if v_uid is null then raise exception 'Sign in to report a room issue.'; end if;
 if not private.has_active_hostel_subscription() then raise exception 'An active hostel subscription is required.'; end if;
 select t.* into v_t
 from public.hostel_tenancies t
 join public.hostel_roommate_occupants o on o.tenancy_id=t.id
 where t.id=p_tenancy_id and t.status='active' and o.student_user_id=v_uid;
 if not found then raise exception 'You are not an active occupant of this room.'; end if;
 if p_category not in ('maintenance','water','electricity','security','cleanliness','rent_or_deposit','other') then
  raise exception 'Choose a valid issue category.';
 end if;
 if length(trim(coalesce(p_subject,'')))<3 or length(trim(coalesce(p_subject,'')))>140 then
  raise exception 'Issue subject must be between 3 and 140 characters.';
 end if;
 if length(trim(coalesce(p_description,'')))<8 or length(trim(coalesce(p_description,'')))>3000 then
  raise exception 'Issue description must be between 8 and 3000 characters.';
 end if;
 select coalesce(nullif(p.display_name,''),'Room occupant'),p.phone into v_name,v_phone
 from public.profiles p where p.id=v_uid;
 insert into public.hostel_issues(
  tenancy_id,student_user_id,landlord_user_id,category,subject,description,status,
  reported_by_user_id,reported_by_name,reported_by_phone
 ) values (
  v_t.id,v_t.student_user_id,v_t.landlord_user_id,p_category,trim(p_subject),trim(p_description),'submitted',
  v_uid,coalesce(v_name,'Room occupant'),v_phone
 ) returning id into v_issue_id;
 return v_issue_id;
end;
$$;

create or replace function private.get_my_hostel_roommate_issues()
returns table(
 id uuid,tenancy_id uuid,category text,subject text,description text,
 status text,landlord_reply text,created_at timestamptz
)
language sql security definer set search_path=''
as $$
 select i.id,i.tenancy_id,i.category,i.subject,i.description,i.status,i.landlord_reply,i.created_at
 from public.hostel_issues i
 join public.hostel_roommate_occupants o on o.tenancy_id=i.tenancy_id
 join public.hostel_tenancies t on t.id=i.tenancy_id and t.status='active'
 where o.student_user_id=auth.jwt()->>'sub'
   and i.reported_by_user_id=auth.jwt()->>'sub'
   and private.has_active_hostel_subscription()
 order by i.created_at desc limit 100;
$$;
create or replace function public.submit_hostel_roommate_issue(p_tenancy_id uuid,p_category text,p_subject text,p_description text)
returns uuid language sql security invoker set search_path=''
as $$ select private.submit_hostel_roommate_issue(p_tenancy_id,p_category,p_subject,p_description); $$;
create or replace function public.get_my_hostel_roommate_issues()
returns table(id uuid,tenancy_id uuid,category text,subject text,description text,status text,landlord_reply text,created_at timestamptz)
language sql security invoker set search_path=''
as $$ select * from private.get_my_hostel_roommate_issues(); $$;
revoke all on function private.submit_hostel_roommate_issue(uuid,text,text,text),private.get_my_hostel_roommate_issues() from public,anon,authenticated;
grant execute on function private.submit_hostel_roommate_issue(uuid,text,text,text),private.get_my_hostel_roommate_issues() to anon,authenticated;
revoke all on function public.submit_hostel_roommate_issue(uuid,text,text,text),public.get_my_hostel_roommate_issues() from public;
grant execute on function public.submit_hostel_roommate_issue(uuid,text,text,text),public.get_my_hostel_roommate_issues() to anon,authenticated;

create or replace function private.manager_hostel_overview()
returns jsonb language plpgsql security definer set search_path to 'public','private'
as $function$
declare v_email text:=lower(coalesce(auth.jwt()->>'email',''));v_result jsonb;
begin
 if v_email<>'barasasido@gmail.com' then raise exception 'Not authorised';end if;
 select jsonb_build_object(
  'summary',jsonb_build_object(
   'hostels',(select count(*) from public.hostel_listings),
   'active_tenants',(select count(*) from public.hostel_tenancies where status='active'),
   'open_issues',(select count(*) from public.hostel_issues where status not in ('resolved','closed')),
   'escalated_issues',(select count(*) from public.hostel_issues where status='escalated'),
   'verified_payments_kes',(select coalesce(sum(amount_kes),0) from public.hostel_rent_transactions where status='verified' and transaction_type in ('booking_deposit','rent_payment'))
  ),
  'issues',coalesce((
   select jsonb_agg(jsonb_build_object(
    'id',i.id,'tenancy_id',i.tenancy_id,'student_name',t.student_name,'student_phone',t.student_phone,
    'reporter_name',coalesce(i.reported_by_name,t.student_name),
    'reporter_phone',coalesce(i.reported_by_phone,t.student_phone),
    'is_roommate_report',(i.reported_by_user_id is not null and i.reported_by_user_id<>t.student_user_id),
    'landlord_user_id',i.landlord_user_id,'category',i.category,'subject',i.subject,
    'description',i.description,'status',i.status,'landlord_reply',i.landlord_reply,
    'manager_note',mn.manager_note,'created_at',i.created_at,
    'hostel_name',h.name,'area',h.area,'room_number',r.room_number
   ) order by i.created_at desc)
   from public.hostel_issues i
   join public.hostel_tenancies t on t.id=i.tenancy_id
   join public.hostel_listings h on h.id=t.hostel_id
   join public.hostel_rooms r on r.id=t.room_id
   left join private.hostel_issue_manager_notes mn on mn.issue_id=i.id
  ),'[]'::jsonb)
 ) into v_result;
 return v_result;
end;
$function$;
