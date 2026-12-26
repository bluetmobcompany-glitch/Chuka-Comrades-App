-- Student-owned accommodation records. Confirmed bookings are created by trusted server-side booking confirmation.
create table if not exists public.hostel_student_accommodations (
  id uuid primary key default gen_random_uuid(),
  student_user_id text not null,
  source text not null check (source in ('student_added','confirmed_booking')),
  hostel_id uuid references public.hostel_listings(id) on delete set null,
  room_id uuid references public.hostel_rooms(id) on delete set null,
  hostel_name text not null,
  area text not null,
  room_number text,
  room_type text,
  rent_kes integer,
  rent_period text,
  landlord_phone text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists hostel_student_accommodations_student_idx on public.hostel_student_accommodations(student_user_id, created_at desc);
alter table public.hostel_student_accommodations enable row level security;
grant select, insert, update, delete on public.hostel_student_accommodations to anon, authenticated;
create policy hostel_student_accommodations_read_own on public.hostel_student_accommodations for select to anon, authenticated using (student_user_id = (auth.jwt() ->> 'sub'));
create policy hostel_student_accommodations_insert_manual on public.hostel_student_accommodations for insert to anon, authenticated with check (student_user_id = (auth.jwt() ->> 'sub') and source = 'student_added');
create policy hostel_student_accommodations_update_manual on public.hostel_student_accommodations for update to anon, authenticated using (student_user_id = (auth.jwt() ->> 'sub') and source = 'student_added') with check (student_user_id = (auth.jwt() ->> 'sub') and source = 'student_added');
create policy hostel_student_accommodations_delete_manual on public.hostel_student_accommodations for delete to anon, authenticated using (student_user_id = (auth.jwt() ->> 'sub') and source = 'student_added');