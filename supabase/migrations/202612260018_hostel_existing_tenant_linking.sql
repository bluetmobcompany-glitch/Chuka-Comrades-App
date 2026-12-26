-- Existing students can request to link a manually added My Room record to a listed room.
-- The landlord must approve before a tenancy, rent account, or issue-reporting access is created.

create table if not exists public.hostel_tenancy_link_requests (
 id uuid primary key default gen_random_uuid(),
 student_accommodation_id uuid not null references public.hostel_student_accommodations(id) on delete cascade,
 student_user_id text not null,
 landlord_user_id text not null,
 student_name text not null default 'Student',
 student_phone text not null default '',
 hostel_id uuid not null references public.hostel_listings(id) on delete restrict,
 room_id uuid not null references public.hostel_rooms(id) on delete restrict,
 status text not null default 'pending' check (status in ('pending','accepted','rejected','cancelled')),
 tenancy_id uuid null references public.hostel_tenancies(id) on delete set null,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 reviewed_at timestamptz null
);
create unique index if not exists hostel_tenancy_link_one_pending_per_accommodation
 on public.hostel_tenancy_link_requests(student_accommodation_id) where status='pending';
create index if not exists hostel_tenancy_link_landlord_status_idx
 on public.hostel_tenancy_link_requests(landlord_user_id,status,created_at desc);
alter table public.hostel_tenancy_link_requests enable row level security;
drop policy if exists hostel_tenancy_link_participant_read on public.hostel_tenancy_link_requests;
create policy hostel_tenancy_link_participant_read on public.hostel_tenancy_link_requests
 for select to anon, authenticated
 using (student_user_id=auth.jwt()->>'sub' or landlord_user_id=auth.jwt()->>'sub');
revoke all on public.hostel_tenancy_link_requests from public, anon, authenticated;
grant select on public.hostel_tenancy_link_requests to anon, authenticated;

create or replace function private.request_existing_hostel_tenancy_link(p_accommodation_id uuid,p_room_id uuid)
returns uuid language plpgsql security definer set search_path=public,private as $$
declare
 v_uid text := auth.jwt()->>'sub';
 v_accommodation public.hostel_student_accommodations%rowtype;
 v_room public.hostel_rooms%rowtype;
 v_hostel public.hostel_listings%rowtype;
 v_profile public.profiles%rowtype;
 v_id uuid;
begin
 if v_uid is null then raise exception 'Sign in is required'; end if;
 select * into v_accommodation from public.hostel_student_accommodations
  where id=p_accommodation_id and student_user_id=v_uid and source='student_added' for update;
 if not found then raise exception 'Your manually added room could not be found'; end if;
 if exists(select 1 from public.hostel_tenancies where student_user_id=v_uid and status in ('active','notice_given') and room_id=p_room_id) then
  raise exception 'You already have an active tenancy for this room';
 end if;
 select * into v_room from public.hostel_rooms where id=p_room_id for share;
 if not found then raise exception 'Room not found'; end if;
 select * into v_hostel from public.hostel_listings where id=v_room.hostel_id and listing_status='published';
 if not found then raise exception 'This hostel is not currently published'; end if;
 if v_room.availability_status not in ('available','occupied') then raise exception 'This room is not accepting tenant link requests'; end if;
 if exists(select 1 from public.hostel_tenancy_link_requests where student_accommodation_id=p_accommodation_id and status='pending') then
  raise exception 'A link request for this room is already awaiting landlord review';
 end if;
 select * into v_profile from public.profiles where id=v_uid;
 insert into public.hostel_tenancy_link_requests(student_accommodation_id,student_user_id,landlord_user_id,hostel_id,room_id,student_name,student_phone)
 values(p_accommodation_id,v_uid,v_hostel.landlord_user_id,v_hostel.id,v_room.id,coalesce(nullif(v_profile.display_name,''),'Chuka student'),coalesce(v_profile.phone,'')) returning id into v_id;
 return v_id;
end $$;

create or replace function private.review_existing_hostel_tenancy_link(
 p_request_id uuid,p_accept boolean,p_move_in_date date default current_date,p_deposit_received_kes integer default 0
) returns uuid language plpgsql security definer set search_path=public,private as $$
declare
 v_uid text := auth.jwt()->>'sub';
 v_req public.hostel_tenancy_link_requests%rowtype;
 v_accommodation public.hostel_student_accommodations%rowtype;
 v_room public.hostel_rooms%rowtype;
 v_hostel public.hostel_listings%rowtype;
 v_profile public.profiles%rowtype;
 v_tenancy_id uuid;
 v_active_count integer;
begin
 if v_uid is null then raise exception 'Sign in is required'; end if;
 if p_deposit_received_kes < 0 then raise exception 'Deposit cannot be negative'; end if;
 select * into v_req from public.hostel_tenancy_link_requests where id=p_request_id and landlord_user_id=v_uid for update;
 if not found or v_req.status<>'pending' then raise exception 'Pending tenant link request not found'; end if;
 if not p_accept then
  update public.hostel_tenancy_link_requests set status='rejected',updated_at=now(),reviewed_at=now() where id=v_req.id;
  return null;
 end if;
 if p_move_in_date is null or p_move_in_date>current_date then raise exception 'Enter a valid move-in date'; end if;
 select * into v_accommodation from public.hostel_student_accommodations
  where id=v_req.student_accommodation_id and student_user_id=v_req.student_user_id for update;
 if not found then raise exception 'Student accommodation record no longer exists'; end if;
 select * into v_room from public.hostel_rooms where id=v_req.room_id and hostel_id=v_req.hostel_id for update;
 if not found then raise exception 'Room no longer exists'; end if;
 select * into v_hostel from public.hostel_listings where id=v_req.hostel_id and landlord_user_id=v_uid and listing_status='published';
 if not found then raise exception 'You no longer manage this published hostel'; end if;
 select count(*) into v_active_count from public.hostel_tenancies
  where room_id=v_room.id and status in ('active','notice_given');
 if v_active_count >= greatest(coalesce(v_room.sharing_capacity,1),1) then raise exception 'This room has reached its registered occupancy capacity'; end if;
 if p_deposit_received_kes>v_room.deposit_kes then raise exception 'Deposit received cannot exceed the room deposit amount'; end if;
 if exists(select 1 from public.hostel_tenancies where student_user_id=v_req.student_user_id and status in ('active','notice_given')) then
  raise exception 'This student already has an active accommodation rent account. End or resolve it before linking another room.';
 end if;
 select * into v_profile from public.profiles where id=v_req.student_user_id;
 insert into public.hostel_tenancies(student_user_id,landlord_user_id,hostel_id,room_id,student_name,student_phone,rent_kes,rent_period,booking_deposit_kes,move_in_date)
 values(v_req.student_user_id,v_uid,v_req.hostel_id,v_req.room_id,
  coalesce(nullif(v_profile.display_name,''),v_accommodation.hostel_name),
  coalesce(v_profile.phone,v_accommodation.landlord_phone,''),
  v_room.rent_kes,v_room.rent_period,p_deposit_received_kes,p_move_in_date)
 returning id into v_tenancy_id;
 if p_deposit_received_kes>0 then
  insert into public.hostel_rent_transactions(tenancy_id,student_user_id,landlord_user_id,transaction_type,amount_kes,payment_method,notes,status,recorded_by,verified_by,verified_at)
  values(v_tenancy_id,v_req.student_user_id,v_uid,'booking_deposit',p_deposit_received_kes,'Existing tenant deposit',
   'Existing tenant deposit confirmed by landlord and credited to rent.', 'verified',v_uid,v_uid,now());
 end if;
 update public.hostel_student_accommodations set hostel_id=v_req.hostel_id,room_id=v_req.room_id,
  hostel_name=v_hostel.name,area=v_hostel.area,room_number=v_room.room_number,room_type=v_room.room_type,
  rent_kes=v_room.rent_kes,rent_period=v_room.rent_period,updated_at=now()
 where id=v_accommodation.id;
 update public.hostel_tenancy_link_requests set status='accepted',tenancy_id=v_tenancy_id,updated_at=now(),reviewed_at=now()
 where id=v_req.id;
 select count(*) into v_active_count from public.hostel_tenancies where room_id=v_room.id and status in ('active','notice_given');
 update public.hostel_rooms set availability_status=case when v_active_count>=greatest(coalesce(v_room.sharing_capacity,1),1) then 'occupied' else 'available' end,updated_at=now()
 where id=v_room.id;
 return v_tenancy_id;
end $$;

create or replace function public.request_existing_hostel_tenancy_link(p_accommodation_id uuid,p_room_id uuid)
returns uuid language sql security invoker set search_path=public,private as $$
 select private.request_existing_hostel_tenancy_link(p_accommodation_id,p_room_id)
$$;
create or replace function public.review_existing_hostel_tenancy_link(p_request_id uuid,p_accept boolean,p_move_in_date date default current_date,p_deposit_received_kes integer default 0)
returns uuid language sql security invoker set search_path=public,private as $$
 select private.review_existing_hostel_tenancy_link(p_request_id,p_accept,p_move_in_date,p_deposit_received_kes)
$$;
revoke all on function private.request_existing_hostel_tenancy_link(uuid,uuid) from public,anon,authenticated;
revoke all on function private.review_existing_hostel_tenancy_link(uuid,boolean,date,integer) from public,anon,authenticated;
grant execute on function private.request_existing_hostel_tenancy_link(uuid,uuid) to anon,authenticated;
grant execute on function private.review_existing_hostel_tenancy_link(uuid,boolean,date,integer) to anon,authenticated;
revoke all on function public.request_existing_hostel_tenancy_link(uuid,uuid) from public;
revoke all on function public.review_existing_hostel_tenancy_link(uuid,boolean,date,integer) from public;
grant execute on function public.request_existing_hostel_tenancy_link(uuid,uuid) to anon,authenticated;
grant execute on function public.review_existing_hostel_tenancy_link(uuid,boolean,date,integer) to anon,authenticated;
