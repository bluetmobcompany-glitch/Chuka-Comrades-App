-- Student class foundation only. This migration does not drop or modify unrelated app tables.
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to anon, authenticated;

create table if not exists public.profiles (
  id text primary key,
  email text,
  display_name text,
  photo_url text,
  registration_number text,
  phone text,
  whatsapp text,
  intake_year smallint,
  class_faculty text,
  class_course text,
  class_year smallint check (class_year between 1 and 6),
  class_semester smallint check (class_semester between 1 and 3),
  class_rep_requested boolean not null default false,
  class_rep_verified boolean not null default false,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);

alter table public.profiles enable row level security;
grant select, insert, update on public.profiles to anon, authenticated;
drop policy if exists profiles_select_own on public.profiles;
create policy profiles_select_own on public.profiles for select to anon, authenticated
  using (id = (select auth.jwt() ->> 'sub'));
drop policy if exists profiles_insert_own on public.profiles;
create policy profiles_insert_own on public.profiles for insert to anon, authenticated
  with check (id = (select auth.jwt() ->> 'sub'));
drop policy if exists profiles_update_own on public.profiles;
create policy profiles_update_own on public.profiles for update to anon, authenticated
  using (id = (select auth.jwt() ->> 'sub'))
  with check (id = (select auth.jwt() ->> 'sub'));

create or replace function private.set_class_rep_from_student_choice()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.class_rep_verified := coalesce(new.class_rep_requested, false);
  return new;
end;
$$;
drop trigger if exists profiles_set_class_rep on public.profiles;
create trigger profiles_set_class_rep before insert or update
  on public.profiles for each row execute function private.set_class_rep_from_student_choice();

create or replace function private.is_class_member(p_faculty text,p_course text,p_year smallint,p_semester smallint)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = (select auth.jwt() ->> 'sub')
      and p.class_faculty = p_faculty and p.class_course = p_course
      and p.class_year = p_year and p.class_semester = p_semester
  );
$$;
create or replace function private.is_class_rep(p_faculty text,p_course text,p_year smallint,p_semester smallint)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = (select auth.jwt() ->> 'sub') and p.class_rep_verified
      and p.class_faculty = p_faculty and p.class_course = p_course
      and p.class_year = p_year and p.class_semester = p_semester
  );
$$;
revoke all on function private.is_class_member(text,text,smallint,smallint) from public;
revoke all on function private.is_class_rep(text,text,smallint,smallint) from public;
grant execute on function private.is_class_member(text,text,smallint,smallint) to anon,authenticated;
grant execute on function private.is_class_rep(text,text,smallint,smallint) to anon,authenticated;

create table if not exists public.class_schedule (
  id uuid primary key default gen_random_uuid(),
  faculty text not null, course text not null,
  year smallint not null check (year between 1 and 6),
  semester smallint not null check (semester between 1 and 3),
  title text not null check (length(trim(title)) between 2 and 120),
  unit_code text, unit_name text,
  day_of_week smallint not null check (day_of_week between 1 and 7),
  start_time time not null, end_time time not null check (end_time > start_time),
  venue text, details text,
  is_active boolean not null default true,
  created_by text not null,
  created_at timestamptz not null default now()
);
create index if not exists class_schedule_cohort_idx on public.class_schedule(faculty,course,year,semester,day_of_week,start_time) where is_active;
alter table public.class_schedule enable row level security;
grant select,insert,update,delete on public.class_schedule to anon,authenticated;
drop policy if exists class_schedule_member_read on public.class_schedule;
create policy class_schedule_member_read on public.class_schedule for select to anon,authenticated
 using (private.is_class_member(faculty,course,year,semester));
drop policy if exists class_schedule_rep_insert on public.class_schedule;
create policy class_schedule_rep_insert on public.class_schedule for insert to anon,authenticated
 with check (created_by=(select auth.jwt()->>'sub') and private.is_class_rep(faculty,course,year,semester));
drop policy if exists class_schedule_rep_update on public.class_schedule;
create policy class_schedule_rep_update on public.class_schedule for update to anon,authenticated
 using (private.is_class_rep(faculty,course,year,semester))
 with check (created_by=(select auth.jwt()->>'sub') and private.is_class_rep(faculty,course,year,semester));
drop policy if exists class_schedule_rep_delete on public.class_schedule;
create policy class_schedule_rep_delete on public.class_schedule for delete to anon,authenticated
 using (private.is_class_rep(faculty,course,year,semester));

create table if not exists public.class_events (
  id uuid primary key default gen_random_uuid(),
  faculty text not null, course text not null,
  year smallint not null check (year between 1 and 6),
  semester smallint not null check (semester between 1 and 3),
  event_type text not null check (event_type in ('assignment','cat','exam')),
  title text not null check (length(trim(title)) between 2 and 120),
  unit_code text, event_at timestamptz not null, venue text, details text,
  created_by text not null, created_at timestamptz not null default now()
);
create index if not exists class_events_cohort_date_idx on public.class_events(faculty,course,year,semester,event_at);
alter table public.class_events enable row level security;
grant select,insert,update,delete on public.class_events to anon,authenticated;
drop policy if exists class_events_member_read on public.class_events;
create policy class_events_member_read on public.class_events for select to anon,authenticated
 using (private.is_class_member(faculty,course,year,semester));
drop policy if exists class_events_rep_insert on public.class_events;
create policy class_events_rep_insert on public.class_events for insert to anon,authenticated
 with check (created_by=(select auth.jwt()->>'sub') and private.is_class_rep(faculty,course,year,semester));
drop policy if exists class_events_rep_update on public.class_events;
create policy class_events_rep_update on public.class_events for update to anon,authenticated
 using (private.is_class_rep(faculty,course,year,semester))
 with check (created_by=(select auth.jwt()->>'sub') and private.is_class_rep(faculty,course,year,semester));
drop policy if exists class_events_rep_delete on public.class_events;
create policy class_events_rep_delete on public.class_events for delete to anon,authenticated
 using (private.is_class_rep(faculty,course,year,semester));

create table if not exists public.class_announcements (
  id uuid primary key default gen_random_uuid(),
  faculty text not null, course text not null,
  year smallint not null check (year between 1 and 6),
  semester smallint not null check (semester between 1 and 3),
  title text not null check (length(trim(title)) between 2 and 120),
  message text not null check (length(trim(message)) between 2 and 1500),
  is_pinned boolean not null default false,
  expires_at timestamptz,
  created_by text not null, created_at timestamptz not null default now()
);
create index if not exists class_announcements_cohort_date_idx on public.class_announcements(faculty,course,year,semester,is_pinned desc,created_at desc);
alter table public.class_announcements enable row level security;
grant select,insert,update,delete on public.class_announcements to anon,authenticated;
drop policy if exists class_announcements_member_read on public.class_announcements;
create policy class_announcements_member_read on public.class_announcements for select to anon,authenticated
 using (private.is_class_member(faculty,course,year,semester));
drop policy if exists class_announcements_rep_insert on public.class_announcements;
create policy class_announcements_rep_insert on public.class_announcements for insert to anon,authenticated
 with check (created_by=(select auth.jwt()->>'sub') and private.is_class_rep(faculty,course,year,semester));
drop policy if exists class_announcements_rep_update on public.class_announcements;
create policy class_announcements_rep_update on public.class_announcements for update to anon,authenticated
 using (private.is_class_rep(faculty,course,year,semester))
 with check (created_by=(select auth.jwt()->>'sub') and private.is_class_rep(faculty,course,year,semester));
drop policy if exists class_announcements_rep_delete on public.class_announcements;
create policy class_announcements_rep_delete on public.class_announcements for delete to anon,authenticated
 using (private.is_class_rep(faculty,course,year,semester));

create or replace function private.class_roster_for_current_rep()
returns table(display_name text,registration_number text)
language plpgsql stable security definer set search_path = ''
as $$
declare caller text := auth.jwt()->>'sub';
declare f text; c text; y smallint; s smallint;
begin
  select class_faculty,class_course,class_year,class_semester into f,c,y,s
  from public.profiles where id=caller and class_rep_verified=true;
  if caller is null or f is null then
    raise exception 'Class representative access required' using errcode='42501';
  end if;
  return query select p.display_name,p.registration_number
    from public.profiles p
    where p.class_faculty=f and p.class_course=c and p.class_year=y and p.class_semester=s
    order by p.display_name;
end;
$$;
revoke all on function private.class_roster_for_current_rep() from public;
grant execute on function private.class_roster_for_current_rep() to anon,authenticated;

create or replace function public.get_my_class_roster()
returns table(display_name text,registration_number text)
language sql stable security invoker set search_path = ''
as $$ select * from private.class_roster_for_current_rep(); $$;
revoke all on function public.get_my_class_roster() from public;
grant execute on function public.get_my_class_roster() to anon,authenticated;

-- Public profile photos are non-sensitive; uploads remain scoped to the owner's folder.
insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('user-avatars','user-avatars',true,5242880,array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public=true,file_size_limit=excluded.file_size_limit,allowed_mime_types=excluded.allowed_mime_types;

drop policy if exists student_avatar_upload_own on storage.objects;
create policy student_avatar_upload_own on storage.objects for insert to anon,authenticated
with check (bucket_id='user-avatars' and (storage.foldername(name))[1]=(select auth.jwt()->>'sub'));
drop policy if exists student_avatar_update_own on storage.objects;
create policy student_avatar_update_own on storage.objects for update to anon,authenticated
using (bucket_id='user-avatars' and (storage.foldername(name))[1]=(select auth.jwt()->>'sub'))
with check (bucket_id='user-avatars' and (storage.foldername(name))[1]=(select auth.jwt()->>'sub'));
drop policy if exists student_avatar_delete_own on storage.objects;
create policy student_avatar_delete_own on storage.objects for delete to anon,authenticated
using (bucket_id='user-avatars' and (storage.foldername(name))[1]=(select auth.jwt()->>'sub'));
