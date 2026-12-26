-- Tenancy accounts, landlord-recorded rent transactions, and student maintenance/support issues.
-- Booking deposits are credited as the first payment on the accommodation rent account.
create table if not exists public.hostel_tenancies (
 id uuid primary key default gen_random_uuid(),
 student_user_id text not null,
 landlord_user_id text not null,
 hostel_id uuid not null references public.hostel_listings(id) on delete restrict,
 room_id uuid not null references public.hostel_rooms(id) on delete restrict,
 student_name text not null,
 student_phone text not null,
 rent_kes integer not null check (rent_kes > 0),
 rent_period text not null check (rent_period in ('monthly','semester','yearly')),
 booking_deposit_kes integer not null default 0 check (booking_deposit_kes >= 0),
 move_in_date date not null default current_date,
 next_due_date date,
 status text not null default 'active' check (status in ('active','notice_given','ended')),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create unique index if not exists hostel_tenancies_one_active_room on public.hostel_tenancies(room_id) where status='active';
create index if not exists hostel_tenancies_student_idx on public.hostel_tenancies(student_user_id,status);
create index if not exists hostel_tenancies_landlord_idx on public.hostel_tenancies(landlord_user_id,status);
create table if not exists public.hostel_rent_transactions (
 id uuid primary key default gen_random_uuid(),
 tenancy_id uuid not null references public.hostel_tenancies(id) on delete restrict,
 student_user_id text not null,
 landlord_user_id text not null,
 transaction_type text not null check (transaction_type in ('booking_deposit','rent_payment','other_charge','adjustment','refund')),
 amount_kes integer not null check (amount_kes > 0),
 payment_date date not null default current_date,
 payment_method text,
 reference text,
 evidence_url text,
 notes text,
 status text not null default 'verified' check (status in ('pending_verification','verified','rejected','disputed')),
 recorded_by text not null,
 verified_by text,
 verified_at timestamptz,
 created_at timestamptz not null default now()
);
create index if not exists hostel_rent_transactions_tenancy_idx on public.hostel_rent_transactions(tenancy_id,payment_date desc);
create table if not exists public.hostel_issues (
 id uuid primary key default gen_random_uuid(),
 tenancy_id uuid not null references public.hostel_tenancies(id) on delete restrict,
 student_user_id text not null,
 landlord_user_id text not null,
 category text not null check (category in ('maintenance','water','electricity','security','cleanliness','rent_or_deposit','other')),
 subject text not null,
 description text not null,
 photo_urls text[] not null default '{}',
 status text not null default 'submitted' check (status in ('submitted','acknowledged','in_progress','waiting_for_student','resolved','escalated','closed')),
 landlord_reply text,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create index if not exists hostel_issues_tenancy_idx on public.hostel_issues(tenancy_id,created_at desc);
alter table public.hostel_tenancies enable row level security;
alter table public.hostel_rent_transactions enable row level security;
alter table public.hostel_issues enable row level security;
grant select,insert,update on public.hostel_tenancies to anon,authenticated;
grant select,insert,update on public.hostel_rent_transactions to anon,authenticated;
grant select,insert,update on public.hostel_issues to anon,authenticated;
create policy hostel_tenancies_participant_read on public.hostel_tenancies for select to anon,authenticated using (student_user_id=(auth.jwt()->>'sub') or landlord_user_id=(auth.jwt()->>'sub'));
create policy hostel_rent_transactions_participant_read on public.hostel_rent_transactions for select to anon,authenticated using (student_user_id=(auth.jwt()->>'sub') or landlord_user_id=(auth.jwt()->>'sub'));
create policy hostel_rent_transactions_student_evidence_insert on public.hostel_rent_transactions for insert to anon,authenticated with check (student_user_id=(auth.jwt()->>'sub') and recorded_by=(auth.jwt()->>'sub') and status='pending_verification' and verified_by is null and verified_at is null and exists(select 1 from public.hostel_tenancies t where t.id=hostel_rent_transactions.tenancy_id and t.student_user_id=(auth.jwt()->>'sub') and t.landlord_user_id=hostel_rent_transactions.landlord_user_id and t.status='active'));
create policy hostel_rent_transactions_landlord_insert on public.hostel_rent_transactions for insert to anon,authenticated with check (landlord_user_id=(auth.jwt()->>'sub') and recorded_by=(auth.jwt()->>'sub') and status='verified' and verified_by=(auth.jwt()->>'sub') and verified_at is not null and exists(select 1 from public.hostel_tenancies t where t.id=tenancy_id and t.landlord_user_id=(auth.jwt()->>'sub') and t.student_user_id=student_user_id));
create policy hostel_rent_transactions_landlord_update on public.hostel_rent_transactions for update to anon,authenticated using (landlord_user_id=(auth.jwt()->>'sub')) with check (landlord_user_id=(auth.jwt()->>'sub') and verified_by=(auth.jwt()->>'sub'));
create policy hostel_issues_participant_read on public.hostel_issues for select to anon,authenticated using (student_user_id=(auth.jwt()->>'sub') or landlord_user_id=(auth.jwt()->>'sub'));
create policy hostel_issues_student_insert on public.hostel_issues for insert to anon,authenticated with check (student_user_id=(auth.jwt()->>'sub') and status='submitted' and exists(select 1 from public.hostel_tenancies t where t.id=hostel_issues.tenancy_id and t.student_user_id=(auth.jwt()->>'sub') and t.landlord_user_id=hostel_issues.landlord_user_id and t.status='active'));
create policy hostel_issues_landlord_update on public.hostel_issues for update to anon,authenticated using (landlord_user_id=(auth.jwt()->>'sub')) with check (landlord_user_id=(auth.jwt()->>'sub'));
create or replace function public.confirm_hostel_booking(p_request_id uuid,p_booking_deposit_received_kes integer default 0,p_payment_method text default null,p_payment_reference text default null)
returns uuid language plpgsql security definer set search_path=public,private as $$
declare v_uid text:=auth.jwt()->>'sub';v_req public.hostel_student_requests%rowtype;v_hostel public.hostel_listings%rowtype;v_room public.hostel_rooms%rowtype;v_tenancy_id uuid;
begin
 if v_uid is null then raise exception 'Sign in is required';end if;
 if p_booking_deposit_received_kes<0 then raise exception 'Deposit amount cannot be negative';end if;
 select * into v_req from public.hostel_student_requests where id=p_request_id for update;
 if not found or v_req.landlord_user_id<>v_uid or v_req.request_type<>'booking' then raise exception 'Booking request not found';end if;
 if v_req.status not in ('open','in_progress') then raise exception 'This booking request is no longer open';end if;
 select * into v_hostel from public.hostel_listings where id=v_req.hostel_id and landlord_user_id=v_uid;
 if not found then raise exception 'Hostel not found';end if;
 select * into v_room from public.hostel_rooms where id=v_req.room_id and hostel_id=v_req.hostel_id for update;
 if not found or v_room.availability_status<>'available' then raise exception 'This room is no longer available';end if;
 if p_booking_deposit_received_kes>v_room.deposit_kes then raise exception 'Recorded booking deposit cannot exceed the room deposit amount';end if;
 insert into public.hostel_tenancies(student_user_id,landlord_user_id,hostel_id,room_id,student_name,student_phone,rent_kes,rent_period,booking_deposit_kes)
 values(v_req.student_user_id,v_uid,v_req.hostel_id,v_req.room_id,v_req.student_name,v_req.student_phone,v_room.rent_kes,v_room.rent_period,p_booking_deposit_received_kes) returning id into v_tenancy_id;
 if p_booking_deposit_received_kes>0 then
  insert into public.hostel_rent_transactions(tenancy_id,student_user_id,landlord_user_id,transaction_type,amount_kes,payment_method,reference,notes,status,recorded_by,verified_by,verified_at)
  values(v_tenancy_id,v_req.student_user_id,v_uid,'booking_deposit',p_booking_deposit_received_kes,p_payment_method,p_payment_reference,'Booking deposit received; credited to the student accommodation rent account.','verified',v_uid,v_uid,now());
 end if;
 insert into public.hostel_student_accommodations(student_user_id,source,hostel_id,room_id,hostel_name,area,room_number,room_type,rent_kes,rent_period,notes)
 values(v_req.student_user_id,'confirmed_booking',v_req.hostel_id,v_req.room_id,v_hostel.name,v_hostel.area,v_room.room_number,v_room.room_type,v_room.rent_kes,v_room.rent_period,'Booking confirmed; rent account is active.');
 update public.hostel_rooms set availability_status='occupied',updated_at=now() where id=v_room.id;
 update public.hostel_student_requests set status='resolved',updated_at=now() where id=v_req.id;
 return v_tenancy_id;
end;$$;
revoke all on function public.confirm_hostel_booking(uuid,integer,text,text) from public;
grant execute on function public.confirm_hostel_booking(uuid,integer,text,text) to anon,authenticated;
