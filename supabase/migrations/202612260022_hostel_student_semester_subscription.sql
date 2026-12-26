-- Student-only KSh 300 per-semester access for Chuka House Connect.
-- The Accommodation Manager controls which semester is active.
-- Paystack activation is performed by the hostel-subscription-paystack Edge Function.
create table if not exists public.hostel_semesters (
  id uuid primary key default gen_random_uuid(),
  semester_name text not null check (length(btrim(semester_name)) between 3 and 80),
  starts_on date not null,
  ends_on date not null,
  amount_kes integer not null default 300 check (amount_kes = 300),
  is_active boolean not null default false,
  created_by text not null,
  created_at timestamptz not null default now(),
  constraint hostel_semesters_date_order check (ends_on >= starts_on)
);
create unique index if not exists hostel_semesters_one_active_idx on public.hostel_semesters (is_active) where is_active;
create table if not exists public.hostel_student_subscriptions (
  id uuid primary key default gen_random_uuid(),
  student_user_id text not null,
  semester_id uuid not null references public.hostel_semesters(id) on delete restrict,
  reference text not null unique,
  amount_subunits integer not null default 30000 check (amount_subunits = 30000),
  currency text not null default 'KES' check (currency = 'KES'),
  status text not null default 'pending' check (status in ('pending','paid','failed')),
  authorization_url text,
  access_code text,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists hostel_student_subscriptions_student_semester_idx on public.hostel_student_subscriptions(student_user_id, semester_id, status);
alter table public.hostel_semesters enable row level security;
alter table public.hostel_student_subscriptions enable row level security;
drop policy if exists hostel_student_subscriptions_read_own on public.hostel_student_subscriptions;
create policy hostel_student_subscriptions_read_own on public.hostel_student_subscriptions for select to anon, authenticated using (student_user_id = (auth.jwt() ->> 'sub'));
create or replace function private.is_current_user_accommodation_manager() returns boolean language sql stable security definer set search_path = pg_catalog as $$ select lower(coalesce(auth.jwt() ->> 'email','')) = 'barasasido@gmail.com'; $$;
revoke all on function private.is_current_user_accommodation_manager() from public;
grant execute on function private.is_current_user_accommodation_manager() to anon, authenticated;
create or replace function private.has_active_hostel_subscription() returns boolean language sql stable security definer set search_path = pg_catalog, public as $$
 select exists(select 1 from public.hostel_semesters s join public.hostel_student_subscriptions p on p.semester_id=s.id where s.is_active and p.student_user_id=(auth.jwt()->>'sub') and p.status='paid' and p.amount_subunits=s.amount_kes*100 and p.currency='KES');
$$;
revoke all on function private.has_active_hostel_subscription() from public;
grant execute on function private.has_active_hostel_subscription() to anon, authenticated;
create or replace function public.get_hostel_subscription_status() returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public as $$
declare v_user_id text:=auth.jwt()->>'sub'; v_semester public.hostel_semesters%rowtype; v_paid boolean:=false;
begin
 if v_user_id is null then raise exception 'Sign in is required'; end if;
 select * into v_semester from public.hostel_semesters where is_active limit 1;
 if not found then return jsonb_build_object('active',false,'paid',false,'semester',null); end if;
 select exists(select 1 from public.hostel_student_subscriptions p where p.student_user_id=v_user_id and p.semester_id=v_semester.id and p.status='paid' and p.amount_subunits=v_semester.amount_kes*100 and p.currency='KES') into v_paid;
 return jsonb_build_object('active',true,'paid',v_paid,'semester',jsonb_build_object('id',v_semester.id,'name',v_semester.semester_name,'starts_on',v_semester.starts_on,'ends_on',v_semester.ends_on,'amount_kes',v_semester.amount_kes));
end; $$;
revoke all on function public.get_hostel_subscription_status() from public;
grant execute on function public.get_hostel_subscription_status() to anon,authenticated;
create or replace function public.manager_hostel_semester_overview() returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public,private as $$
declare v_semester public.hostel_semesters%rowtype; v_paid bigint:=0; v_pending bigint:=0;
begin
 if not private.is_current_user_accommodation_manager() then raise exception 'Not authorised'; end if;
 select * into v_semester from public.hostel_semesters where is_active limit 1;
 if not found then return jsonb_build_object('active_semester',null,'paid_count',0,'pending_count',0); end if;
 select count(*) filter(where status='paid'),count(*) filter(where status='pending') into v_paid,v_pending from public.hostel_student_subscriptions where semester_id=v_semester.id;
 return jsonb_build_object('active_semester',jsonb_build_object('id',v_semester.id,'name',v_semester.semester_name,'starts_on',v_semester.starts_on,'ends_on',v_semester.ends_on,'amount_kes',v_semester.amount_kes),'paid_count',v_paid,'pending_count',v_pending);
end; $$;
revoke all on function public.manager_hostel_semester_overview() from public;
grant execute on function public.manager_hostel_semester_overview() to anon,authenticated;
create or replace function public.manager_set_hostel_semester(p_semester_name text,p_starts_on date,p_ends_on date) returns jsonb language plpgsql security definer set search_path=pg_catalog,public,private as $$
declare v_id uuid;
begin
 if not private.is_current_user_accommodation_manager() then raise exception 'Not authorised'; end if;
 if length(btrim(coalesce(p_semester_name,'')))<3 or length(btrim(p_semester_name))>80 then raise exception 'Enter a semester name between 3 and 80 characters'; end if;
 if p_starts_on is null or p_ends_on is null or p_ends_on<p_starts_on then raise exception 'Enter valid semester start and end dates'; end if;
 update public.hostel_semesters set is_active=false where is_active=true;
 insert into public.hostel_semesters(semester_name,starts_on,ends_on,amount_kes,is_active,created_by) values(btrim(p_semester_name),p_starts_on,p_ends_on,300,true,auth.jwt()->>'sub') returning id into v_id;
 return jsonb_build_object('success',true,'semester_id',v_id);
end; $$;
revoke all on function public.manager_set_hostel_semester(text,date,date) from public;
grant execute on function public.manager_set_hostel_semester(text,date,date) to anon,authenticated;
drop policy if exists hostel_listings_public_read on public.hostel_listings;
create policy hostel_listings_public_read on public.hostel_listings for select to anon,authenticated using(listing_status='published' and (select private.has_active_hostel_subscription()));
drop policy if exists hostel_rooms_published_read on public.hostel_rooms;
create policy hostel_rooms_published_read on public.hostel_rooms for select to anon,authenticated using(exists(select 1 from public.hostel_listings h where h.id=hostel_rooms.hostel_id and h.listing_status='published') and (select private.has_active_hostel_subscription()));
drop policy if exists hostel_room_type_media_read on public.hostel_room_type_media;
create policy hostel_room_type_media_read on public.hostel_room_type_media for select to anon,authenticated using(exists(select 1 from public.hostel_listings h where h.id=hostel_room_type_media.hostel_id and ((h.listing_status='published' and (select private.has_active_hostel_subscription())) or h.landlord_user_id=(auth.jwt()->>'sub'))));
drop policy if exists hostel_student_accommodations_read_own on public.hostel_student_accommodations;
create policy hostel_student_accommodations_read_own on public.hostel_student_accommodations for select to anon,authenticated using(student_user_id=(auth.jwt()->>'sub') and (select private.has_active_hostel_subscription()));
drop policy if exists hostel_student_accommodations_insert_manual on public.hostel_student_accommodations;
create policy hostel_student_accommodations_insert_manual on public.hostel_student_accommodations for insert to anon,authenticated with check(student_user_id=(auth.jwt()->>'sub') and source='student_added' and (select private.has_active_hostel_subscription()));
drop policy if exists hostel_student_accommodations_update_manual on public.hostel_student_accommodations;
create policy hostel_student_accommodations_update_manual on public.hostel_student_accommodations for update to anon,authenticated using(student_user_id=(auth.jwt()->>'sub') and source='student_added' and (select private.has_active_hostel_subscription())) with check(student_user_id=(auth.jwt()->>'sub') and source='student_added' and (select private.has_active_hostel_subscription()));
drop policy if exists hostel_student_accommodations_delete_manual on public.hostel_student_accommodations;
create policy hostel_student_accommodations_delete_manual on public.hostel_student_accommodations for delete to anon,authenticated using(student_user_id=(auth.jwt()->>'sub') and source='student_added' and (select private.has_active_hostel_subscription()));
drop policy if exists hostel_requests_student_read_own on public.hostel_student_requests;
create policy hostel_requests_student_read_own on public.hostel_student_requests for select to anon,authenticated using(student_user_id=(auth.jwt()->>'sub') and (select private.has_active_hostel_subscription()));
drop policy if exists hostel_requests_student_insert on public.hostel_student_requests;
create policy hostel_requests_student_insert on public.hostel_student_requests for insert to anon,authenticated with check(student_user_id=(auth.jwt()->>'sub') and (select private.has_active_hostel_subscription()) and exists(select 1 from public.hostel_listings h where h.id=hostel_student_requests.hostel_id and h.landlord_user_id=hostel_student_requests.landlord_user_id and h.listing_status='published') and (room_id is null or exists(select 1 from public.hostel_rooms r where r.id=hostel_student_requests.room_id and r.hostel_id=hostel_student_requests.hostel_id and r.availability_status='available')));
drop policy if exists hostel_tenancies_participant_read on public.hostel_tenancies;
create policy hostel_tenancies_participant_read on public.hostel_tenancies for select to anon,authenticated using(landlord_user_id=(auth.jwt()->>'sub') or (student_user_id=(auth.jwt()->>'sub') and (select private.has_active_hostel_subscription())));
drop policy if exists hostel_tenancy_link_participant_read on public.hostel_tenancy_link_requests;
create policy hostel_tenancy_link_participant_read on public.hostel_tenancy_link_requests for select to anon,authenticated using(landlord_user_id=(auth.jwt()->>'sub') or (student_user_id=(auth.jwt()->>'sub') and (select private.has_active_hostel_subscription())));
drop policy if exists hostel_rent_transactions_participant_read on public.hostel_rent_transactions;
create policy hostel_rent_transactions_participant_read on public.hostel_rent_transactions for select to anon,authenticated using(landlord_user_id=(auth.jwt()->>'sub') or (student_user_id=(auth.jwt()->>'sub') and (select private.has_active_hostel_subscription())));
drop policy if exists hostel_rent_transactions_student_evidence_insert on public.hostel_rent_transactions;
create policy hostel_rent_transactions_student_evidence_insert on public.hostel_rent_transactions for insert to anon,authenticated with check(student_user_id=(auth.jwt()->>'sub') and (select private.has_active_hostel_subscription()) and recorded_by=(auth.jwt()->>'sub') and status='pending_verification' and verified_by is null and verified_at is null and exists(select 1 from public.hostel_tenancies t where t.id=hostel_rent_transactions.tenancy_id and t.student_user_id=(auth.jwt()->>'sub') and t.landlord_user_id=hostel_rent_transactions.landlord_user_id and t.status='active'));
drop policy if exists hostel_issues_participant_read on public.hostel_issues;
create policy hostel_issues_participant_read on public.hostel_issues for select to anon,authenticated using(landlord_user_id=(auth.jwt()->>'sub') or (student_user_id=(auth.jwt()->>'sub') and (select private.has_active_hostel_subscription())));
drop policy if exists hostel_issues_student_insert on public.hostel_issues;
create policy hostel_issues_student_insert on public.hostel_issues for insert to anon,authenticated with check(student_user_id=(auth.jwt()->>'sub') and (select private.has_active_hostel_subscription()) and status='submitted' and exists(select 1 from public.hostel_tenancies t where t.id=hostel_issues.tenancy_id and t.student_user_id=(auth.jwt()->>'sub') and t.landlord_user_id=hostel_issues.landlord_user_id and t.status='active'));
