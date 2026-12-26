create or replace function private.search_hostel_roommate_students(p_query text)
returns table(user_id text,display_name text,photo_url text) language plpgsql security definer set search_path=''
as $$ declare v_uid text:=auth.jwt()->>'sub'; begin
 if v_uid is null or length(trim(coalesce(p_query,'')))<2 then return; end if;
 if not private.has_active_hostel_subscription() then raise exception 'An active hostel subscription is required.'; end if;
 return query select p.id,coalesce(nullif(p.display_name,''),'Chuka student'),p.photo_url
 from public.profiles p where p.id<>v_uid
 and (p.display_name ilike '%'||trim(p_query)||'%' or p.registration_number ilike '%'||trim(p_query)||'%')
 and not exists(select 1 from public.hostel_roommate_occupants o where o.student_user_id=p.id)
 and not exists(select 1 from public.hostel_tenancies t where t.student_user_id=p.id and t.status='active')
 order by p.display_name limit 12;
end; $$;
create or replace function private.add_hostel_roommate(p_tenancy_id uuid,p_roommate_user_id text)
returns jsonb language plpgsql security definer set search_path=''
as $$ declare v_uid text:=auth.jwt()->>'sub'; v_t public.hostel_tenancies%rowtype; v_capacity integer; v_count integer; begin
 if v_uid is null or not private.has_active_hostel_subscription() then raise exception 'An active hostel subscription is required.'; end if;
 select * into v_t from public.hostel_tenancies where id=p_tenancy_id and student_user_id=v_uid and status='active' for update;
 if not found then raise exception 'Only the primary tenant of an active room can add a roommate.'; end if;
 if p_roommate_user_id is null or p_roommate_user_id=v_uid then raise exception 'Choose another student.'; end if;
 if not exists(select 1 from public.profiles p where p.id=p_roommate_user_id) then raise exception 'The selected student account was not found.'; end if;
 if exists(select 1 from public.hostel_roommate_occupants o where o.student_user_id=p_roommate_user_id)
    or exists(select 1 from public.hostel_tenancies t where t.student_user_id=p_roommate_user_id and t.status='active') then
   raise exception 'This student already has an active accommodation record.';
 end if;
 select sharing_capacity into v_capacity from public.hostel_rooms where id=v_t.room_id;
 select 1+count(*) into v_count from public.hostel_roommate_occupants where tenancy_id=p_tenancy_id;
 if v_count>=coalesce(v_capacity,1) then raise exception 'This room has reached its maximum occupancy.'; end if;
 insert into public.hostel_roommate_occupants(tenancy_id,student_user_id,added_by_user_id) values(p_tenancy_id,p_roommate_user_id,v_uid);
 return jsonb_build_object('success',true);
end; $$;