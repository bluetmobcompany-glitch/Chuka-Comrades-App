-- Close security-definer RPC paths that could otherwise bypass the hostel subscription RLS checks.
create or replace function public.get_published_hostel_landlord_contacts(p_hostel_ids uuid[])
returns table(hostel_id uuid, landlord_name text, landlord_whatsapp text)
language sql stable security definer
set search_path = pg_catalog, public, private
as $$
  select h.id,p.display_name,
    coalesce(nullif(regexp_replace(coalesce(p.whatsapp,''),'[[:space:]]','','g'),''),
             nullif(regexp_replace(coalesce(p.phone,''),'[[:space:]]','','g'),''))
  from public.hostel_listings h
  left join public.profiles p on p.id=h.landlord_user_id
  where h.listing_status='published'
    and h.id=any(coalesce(p_hostel_ids,'{}'::uuid[]))
    and (select private.has_active_hostel_subscription());
$$;
revoke all on function public.get_published_hostel_landlord_contacts(uuid[]) from public;
grant execute on function public.get_published_hostel_landlord_contacts(uuid[]) to anon,authenticated;

create or replace function private.request_existing_hostel_tenancy_link(p_accommodation_id uuid,p_room_id uuid)
returns uuid language plpgsql security definer
set search_path=public,private
as $$
declare
 v_uid text:=auth.jwt()->>'sub';
 v_accommodation public.hostel_student_accommodations%rowtype;
 v_room public.hostel_rooms%rowtype;
 v_hostel public.hostel_listings%rowtype;
 v_profile public.profiles%rowtype;
 v_id uuid;
begin
 if v_uid is null then raise exception 'Sign in is required'; end if;
 if not private.has_active_hostel_subscription() then raise exception 'An active hostel semester subscription is required'; end if;
 select * into v_accommodation from public.hostel_student_accommodations where id=p_accommodation_id and student_user_id=v_uid and source='student_added' for update;
 if not found then raise exception 'Your manually added room could not be found'; end if;
 select * into v_room from public.hostel_rooms where id=p_room_id for share;
 if not found then raise exception 'Room not found'; end if;
 select * into v_hostel from public.hostel_listings where id=v_room.hostel_id and listing_status='published';
 if not found then raise exception 'This hostel is not currently published'; end if;
 if v_room.availability_status not in ('available','occupied') then raise exception 'This room is not accepting tenant link requests'; end if;
 if exists(select 1 from public.hostel_tenancies where student_user_id=v_uid and status in ('active','notice_given') and room_id=p_room_id) then raise exception 'You already have an active tenancy for this room'; end if;
 if exists(select 1 from public.hostel_tenancy_link_requests where student_accommodation_id=p_accommodation_id and status='pending') then raise exception 'A link request for this room is already awaiting landlord review'; end if;
 select * into v_profile from public.profiles where id=v_uid;
 insert into public.hostel_tenancy_link_requests(student_accommodation_id,student_user_id,landlord_user_id,hostel_id,room_id,student_name,student_phone)
 values(p_accommodation_id,v_uid,v_hostel.landlord_user_id,v_hostel.id,v_room.id,coalesce(nullif(v_profile.display_name,''),'Chuka student'),coalesce(v_profile.phone,''))
 returning id into v_id;
 return v_id;
end;
$$;

create or replace function private.student_escalate_hostel_issue(p_issue_id uuid)
returns void language plpgsql security definer
set search_path=public,private
as $$
declare v_uid text:=auth.jwt()->>'sub';
begin
 if v_uid is null then raise exception 'Sign in is required'; end if;
 if not private.has_active_hostel_subscription() then raise exception 'An active hostel semester subscription is required'; end if;
 update public.hostel_issues set status='escalated',updated_at=now()
 where id=p_issue_id and student_user_id=v_uid and status not in ('resolved','closed');
 if not found then raise exception 'Issue not found, already closed, or not owned by this student'; end if;
end;
$$;
