-- Chuka House Connect landlord workspace. Approved landlords publish and manage their own listings without per-listing review.
create table if not exists public.hostel_listings (
 id uuid primary key default gen_random_uuid(), landlord_user_id text not null,
 name text not null check(length(trim(name)) between 3 and 120),
 area text not null check(area in ('Mungoni','Marine','Slaughter','Ndagani','Lowlands','Juveras','Chuka Town','Custom')),
 address text, nearby_landmark text, google_maps_url text, description text not null default '', house_rules text not null default '',
 utilities_included text[] not null default '{}', photos text[] not null default '{}',
 listing_status text not null default 'published' check(listing_status in ('published','hidden')),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index if not exists hostel_listings_owner_idx on public.hostel_listings(landlord_user_id,created_at desc);
create table if not exists public.hostel_rooms (
 id uuid primary key default gen_random_uuid(), hostel_id uuid not null references public.hostel_listings(id) on delete cascade,
 room_number text not null, room_type text not null check(room_type in ('Single room','Bedsitter','One bedroom','Shared room')),
 rent_kes integer not null check(rent_kes>0), rent_period text not null default 'monthly' check(rent_period in ('monthly','semester')),
 deposit_kes integer not null default 0 check(deposit_kes>=0), sharing_capacity integer not null default 1 check(sharing_capacity between 1 and 10),
 availability_status text not null default 'available' check(availability_status in ('available','occupied','unavailable')),
 provided_items text[] not null default '{}', created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 unique(hostel_id,room_number)
);
create index if not exists hostel_rooms_listing_idx on public.hostel_rooms(hostel_id,availability_status);
create table if not exists public.landlord_payment_instructions (
 landlord_user_id text primary key, mpesa_enabled boolean not null default false, mpesa_method text check(mpesa_method in ('phone','till','paybill')),
 mpesa_phone_number text,mpesa_till_number text,mpesa_paybill_number text,mpesa_account_number text,mpesa_account_name text,
 bank_enabled boolean not null default false,bank_name text,bank_account_name text,bank_account_number text,cash_enabled boolean not null default false,
 updated_at timestamptz not null default now(),constraint landlord_payment_method_required check(mpesa_enabled or bank_enabled or cash_enabled)
);
create table if not exists public.hostel_student_requests (
 id uuid primary key default gen_random_uuid(),hostel_id uuid references public.hostel_listings(id) on delete cascade,
 room_id uuid references public.hostel_rooms(id) on delete set null,landlord_user_id text not null,student_user_id text,
 student_name text not null,student_phone text not null,request_type text not null default 'room_enquiry' check(request_type in ('room_enquiry','booking','maintenance','other')),
 message text not null,status text not null default 'open' check(status in ('open','in_progress','resolved','closed')),
 created_at timestamptz not null default now(),updated_at timestamptz not null default now()
);
alter table public.hostel_listings enable row level security; alter table public.hostel_rooms enable row level security;
alter table public.landlord_payment_instructions enable row level security; alter table public.hostel_student_requests enable row level security;
grant select,insert,update,delete on public.hostel_listings to anon,authenticated;
grant select,insert,update,delete on public.hostel_rooms to anon,authenticated;
grant select,insert,update,delete on public.landlord_payment_instructions to authenticated;
grant select,update on public.hostel_student_requests to authenticated;
drop policy if exists hostel_listings_public_read on public.hostel_listings;
create policy hostel_listings_public_read on public.hostel_listings for select to anon,authenticated using(listing_status='published');
drop policy if exists hostel_listings_owner_read on public.hostel_listings;
create policy hostel_listings_owner_read on public.hostel_listings for select to authenticated using(landlord_user_id=auth.jwt()->>'sub');
drop policy if exists hostel_listings_owner_insert on public.hostel_listings;
create policy hostel_listings_owner_insert on public.hostel_listings for insert to authenticated with check(landlord_user_id=auth.jwt()->>'sub' and exists(select 1 from public.landlord_applications a where a.user_id=auth.jwt()->>'sub' and a.status='approved'));
drop policy if exists hostel_listings_owner_update on public.hostel_listings;
create policy hostel_listings_owner_update on public.hostel_listings for update to authenticated using(landlord_user_id=auth.jwt()->>'sub' and exists(select 1 from public.landlord_applications a where a.user_id=auth.jwt()->>'sub' and a.status='approved')) with check(landlord_user_id=auth.jwt()->>'sub' and exists(select 1 from public.landlord_applications a where a.user_id=auth.jwt()->>'sub' and a.status='approved'));
drop policy if exists hostel_listings_owner_delete on public.hostel_listings;
create policy hostel_listings_owner_delete on public.hostel_listings for delete to authenticated using(landlord_user_id=auth.jwt()->>'sub' and exists(select 1 from public.landlord_applications a where a.user_id=auth.jwt()->>'sub' and a.status='approved'));
drop policy if exists hostel_rooms_public_read on public.hostel_rooms;
create policy hostel_rooms_public_read on public.hostel_rooms for select to anon,authenticated using(availability_status='available' and exists(select 1 from public.hostel_listings h where h.id=hostel_id and h.listing_status='published'));
drop policy if exists hostel_rooms_owner_all on public.hostel_rooms;
create policy hostel_rooms_owner_all on public.hostel_rooms for all to authenticated using(exists(select 1 from public.hostel_listings h join public.landlord_applications a on a.user_id=h.landlord_user_id where h.id=hostel_id and h.landlord_user_id=auth.jwt()->>'sub' and a.status='approved')) with check(exists(select 1 from public.hostel_listings h join public.landlord_applications a on a.user_id=h.landlord_user_id where h.id=hostel_id and h.landlord_user_id=auth.jwt()->>'sub' and a.status='approved'));
drop policy if exists landlord_payment_owner_all on public.landlord_payment_instructions;
create policy landlord_payment_owner_all on public.landlord_payment_instructions for all to authenticated using(landlord_user_id=auth.jwt()->>'sub' and exists(select 1 from public.landlord_applications a where a.user_id=auth.jwt()->>'sub' and a.status='approved')) with check(landlord_user_id=auth.jwt()->>'sub' and exists(select 1 from public.landlord_applications a where a.user_id=auth.jwt()->>'sub' and a.status='approved'));
drop policy if exists hostel_requests_landlord_read on public.hostel_student_requests;
create policy hostel_requests_landlord_read on public.hostel_student_requests for select to authenticated using(landlord_user_id=auth.jwt()->>'sub');
drop policy if exists hostel_requests_landlord_update on public.hostel_student_requests;
create policy hostel_requests_landlord_update on public.hostel_student_requests for update to authenticated using(landlord_user_id=auth.jwt()->>'sub') with check(landlord_user_id=auth.jwt()->>'sub');

drop policy if exists hostel_requests_student_insert on public.hostel_student_requests;
create policy hostel_requests_student_insert on public.hostel_student_requests for insert to authenticated
with check (
 student_user_id=auth.jwt()->>'sub'
 and exists(select 1 from public.hostel_listings h where h.id=hostel_id and h.landlord_user_id=hostel_student_requests.landlord_user_id and h.listing_status='published')
 and (room_id is null or exists(select 1 from public.hostel_rooms r where r.id=room_id and r.hostel_id=hostel_student_requests.hostel_id and r.availability_status='available'))
);
