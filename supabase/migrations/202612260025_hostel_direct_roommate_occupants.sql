create table if not exists public.hostel_roommate_occupants (
 id uuid primary key default gen_random_uuid(),
 tenancy_id uuid not null references public.hostel_tenancies(id) on delete cascade,
 student_user_id text not null,
 added_by_user_id text not null,
 created_at timestamptz not null default now(),
 constraint hostel_roommate_occupants_not_primary check(student_user_id<>added_by_user_id),
 constraint hostel_roommate_occupants_tenancy_student_key unique(tenancy_id,student_user_id),
 constraint hostel_roommate_occupants_student_key unique(student_user_id)
);
create index if not exists hostel_roommate_occupants_tenancy_idx on public.hostel_roommate_occupants(tenancy_id);
alter table public.hostel_roommate_occupants enable row level security;
revoke all on public.hostel_roommate_occupants from anon,authenticated;
grant select on public.hostel_roommate_occupants to anon,authenticated;
create policy hostel_roommate_occupants_read on public.hostel_roommate_occupants for select to anon,authenticated using (
 exists(select 1 from public.hostel_tenancies t where t.id=tenancy_id and t.student_user_id=auth.jwt()->>'sub')
 or exists(select 1 from public.hostel_tenancies t where t.id=tenancy_id and t.landlord_user_id=auth.jwt()->>'sub')
);
create or replace function private.search_hostel_roommate_students(p_query text)
returns table(user_id text,display_name text,photo_url text) language plpgsql security definer set search_path=''
as $$ declare v_uid text:=auth.jwt()->>'sub'; begin
 if v_uid is null or length(trim(coalesce(p_query,'')))<2 then return; end if;
 if not private.has_active_hostel_subscription() then raise exception 'An active hostel subscription is required.'; end if;
 return query select p.id,coalesce(nullif(p.display_name,''),'Chuka student'),p.photo_url
 from public.profiles p where p.id<>v_uid
 and (p.display_name ilike '%'||trim(p_query)||'%' or p.registration_number ilike '%'||trim(p_query)||'%')
 and not exists(select 1 from public.hostel_roommate_occupants o where o.student_user_id=p.id)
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
 if exists(select 1 from public.hostel_roommate_occupants o where o.student_user_id=p_roommate_user_id) then raise exception 'This student is already listed as a roommate in another room.'; end if;
 select sharing_capacity into v_capacity from public.hostel_rooms where id=v_t.room_id;
 select 1+count(*) into v_count from public.hostel_roommate_occupants where tenancy_id=p_tenancy_id;
 if v_count>=coalesce(v_capacity,1) then raise exception 'This room has reached its maximum occupancy.'; end if;
 insert into public.hostel_roommate_occupants(tenancy_id,student_user_id,added_by_user_id) values(p_tenancy_id,p_roommate_user_id,v_uid);
 return jsonb_build_object('success',true);
end; $$;
create or replace function private.remove_hostel_roommate(p_occupant_id uuid)
returns jsonb language plpgsql security definer set search_path=''
as $$ declare v_uid text:=auth.jwt()->>'sub'; begin
 if v_uid is null then raise exception 'Sign in to continue.'; end if;
 delete from public.hostel_roommate_occupants o using public.hostel_tenancies t
 where o.id=p_occupant_id and t.id=o.tenancy_id and t.student_user_id=v_uid;
 if not found then raise exception 'Only the primary tenant who added the roommate can remove them.'; end if;
 return jsonb_build_object('success',true);
end; $$;
create or replace function private.get_my_hostel_roommates()
returns table(tenancy_id uuid,id uuid,student_user_id text,display_name text,photo_url text,created_at timestamptz)
language sql security definer set search_path='' as $$
 select o.tenancy_id,o.id,o.student_user_id,coalesce(nullif(p.display_name,''),'Chuka student'),p.photo_url,o.created_at
 from public.hostel_roommate_occupants o join public.hostel_tenancies t on t.id=o.tenancy_id join public.profiles p on p.id=o.student_user_id
 where t.student_user_id=auth.jwt()->>'sub' and private.has_active_hostel_subscription() order by o.created_at;
$$;
create or replace function private.get_landlord_hostel_roommates()
returns table(tenancy_id uuid,primary_student_name text,room_number text,roommate_name text,roommate_user_id text,added_at timestamptz)
language sql security definer set search_path='' as $$
 select o.tenancy_id,t.student_name,r.room_number,coalesce(nullif(p.display_name,''),'Chuka student'),o.student_user_id,o.created_at
 from public.hostel_roommate_occupants o join public.hostel_tenancies t on t.id=o.tenancy_id
 join public.hostel_listings h on h.id=t.hostel_id join public.hostel_rooms r on r.id=t.room_id join public.profiles p on p.id=o.student_user_id
 where t.landlord_user_id=auth.jwt()->>'sub' order by o.created_at desc;
$$;
create or replace function public.search_hostel_roommate_students(p_query text) returns table(user_id text,display_name text,photo_url text) language sql security invoker set search_path='' as $$ select * from private.search_hostel_roommate_students(p_query); $$;
create or replace function public.add_hostel_roommate(p_tenancy_id uuid,p_roommate_user_id text) returns jsonb language sql security invoker set search_path='' as $$ select private.add_hostel_roommate(p_tenancy_id,p_roommate_user_id); $$;
create or replace function public.remove_hostel_roommate(p_occupant_id uuid) returns jsonb language sql security invoker set search_path='' as $$ select private.remove_hostel_roommate(p_occupant_id); $$;
create or replace function public.get_my_hostel_roommates() returns table(tenancy_id uuid,id uuid,student_user_id text,display_name text,photo_url text,created_at timestamptz) language sql security invoker set search_path='' as $$ select * from private.get_my_hostel_roommates(); $$;
create or replace function public.get_landlord_hostel_roommates() returns table(tenancy_id uuid,primary_student_name text,room_number text,roommate_name text,roommate_user_id text,added_at timestamptz) language sql security invoker set search_path='' as $$ select * from private.get_landlord_hostel_roommates(); $$;
revoke all on function private.search_hostel_roommate_students(text),private.add_hostel_roommate(uuid,text),private.remove_hostel_roommate(uuid),private.get_my_hostel_roommates(),private.get_landlord_hostel_roommates() from public,anon,authenticated;
grant execute on function private.search_hostel_roommate_students(text),private.add_hostel_roommate(uuid,text),private.remove_hostel_roommate(uuid),private.get_my_hostel_roommates(),private.get_landlord_hostel_roommates() to anon,authenticated;
grant execute on function public.search_hostel_roommate_students(text),public.add_hostel_roommate(uuid,text),public.remove_hostel_roommate(uuid),public.get_my_hostel_roommates(),public.get_landlord_hostel_roommates() to anon,authenticated;