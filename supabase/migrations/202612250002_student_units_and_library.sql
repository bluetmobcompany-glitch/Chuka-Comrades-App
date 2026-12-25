-- Student-only class units, lecturer invitations and moderated learning library.
-- Lecturer verification records are populated by the trusted admin workflow, never by students.
create table if not exists public.verified_lecturers (
  user_id text primary key,
  email text not null unique,
  verified_at timestamptz not null default now()
);
alter table public.verified_lecturers enable row level security;
revoke all on public.verified_lecturers from public,anon,authenticated;
grant all on public.verified_lecturers to service_role;

create table if not exists public.class_units (
  id uuid primary key default gen_random_uuid(),
  faculty text not null, course text not null,
  year smallint not null check (year between 1 and 6),
  semester smallint not null check (semester between 1 and 3),
  unit_code text not null check (length(trim(unit_code)) between 2 and 30),
  unit_name text not null check (length(trim(unit_name)) between 2 and 160),
  lecturer_email text not null,
  lecturer_user_id text not null,
  invitation_status text not null default 'pending' check (invitation_status in ('pending','accepted')),
  invited_by text not null,
  accepted_at timestamptz,
  created_at timestamptz not null default now(),
  unique(faculty,course,year,semester,unit_code)
);
alter table public.class_units enable row level security;
grant select on public.class_units to anon,authenticated;
drop policy if exists class_units_members_read on public.class_units;
create policy class_units_members_read on public.class_units for select to anon,authenticated
using (
 private.is_class_member(faculty,course,year,semester)
 or lecturer_user_id=(select auth.jwt()->>'sub')
);

create or replace function private.invite_class_unit_lecturer(
 p_faculty text,p_course text,p_year smallint,p_semester smallint,
 p_unit_code text,p_unit_name text,p_lecturer_email text
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare caller text := auth.jwt()->>'sub';
declare lecturer_id text;
declare existing public.class_units%rowtype;
declare result_id uuid;
begin
 if caller is null or not private.is_class_rep(p_faculty,p_course,p_year,p_semester) then
   raise exception 'Class representative access required' using errcode='42501';
 end if;
 select user_id into lecturer_id from public.verified_lecturers
 where lower(email)=lower(trim(p_lecturer_email));
 if lecturer_id is null then
   raise exception 'No verified lecturer account is registered with that email address.';
 end if;
 select * into existing from public.class_units
 where faculty=p_faculty and course=p_course and year=p_year and semester=p_semester
 and upper(unit_code)=upper(trim(p_unit_code)) for update;
 if found then
   if existing.lecturer_user_id<>lecturer_id then
     raise exception 'This unit already has a lecturer assigned. Only one lecturer is allowed per unit.';
   end if;
   update public.class_units set unit_name=trim(p_unit_name),lecturer_email=lower(trim(p_lecturer_email))
   where id=existing.id returning id into result_id;
   return result_id;
 end if;
 insert into public.class_units(faculty,course,year,semester,unit_code,unit_name,lecturer_email,lecturer_user_id,invited_by)
 values(p_faculty,p_course,p_year,p_semester,upper(trim(p_unit_code)),trim(p_unit_name),lower(trim(p_lecturer_email)),lecturer_id,caller)
 returning id into result_id;
 return result_id;
end;
$$;
revoke all on function private.invite_class_unit_lecturer(text,text,smallint,smallint,text,text,text) from public;
grant execute on function private.invite_class_unit_lecturer(text,text,smallint,smallint,text,text,text) to anon,authenticated;

create or replace function public.invite_class_unit_lecturer(
 p_faculty text,p_course text,p_year smallint,p_semester smallint,
 p_unit_code text,p_unit_name text,p_lecturer_email text
) returns uuid language sql security invoker set search_path = ''
as $$ select private.invite_class_unit_lecturer(p_faculty,p_course,p_year,p_semester,p_unit_code,p_unit_name,p_lecturer_email); $$;
revoke all on function public.invite_class_unit_lecturer(text,text,smallint,smallint,text,text,text) from public;
grant execute on function public.invite_class_unit_lecturer(text,text,smallint,smallint,text,text,text) to anon,authenticated;

create or replace function private.accept_class_unit_invitation(p_unit_id uuid)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare caller text := auth.jwt()->>'sub';
begin
 if caller is null then raise exception 'Sign in required' using errcode='42501'; end if;
 update public.class_units set invitation_status='accepted',accepted_at=now()
 where id=p_unit_id and lecturer_user_id=caller and invitation_status='pending';
 if not found then raise exception 'This invitation is not available for your account.'; end if;
 return true;
end;
$$;
revoke all on function private.accept_class_unit_invitation(uuid) from public;
grant execute on function private.accept_class_unit_invitation(uuid) to anon,authenticated;
create or replace function public.accept_class_unit_invitation(p_unit_id uuid)
returns boolean language sql security invoker set search_path = ''
as $$ select private.accept_class_unit_invitation(p_unit_id); $$;
revoke all on function public.accept_class_unit_invitation(uuid) from public;
grant execute on function public.accept_class_unit_invitation(uuid) to anon,authenticated;

create or replace function private.is_assigned_unit_lecturer(p_unit_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
 select exists(select 1 from public.class_units u where u.id=p_unit_id
  and u.lecturer_user_id=(select auth.jwt()->>'sub') and u.invitation_status='accepted');
$$;
revoke all on function private.is_assigned_unit_lecturer(uuid) from public;
grant execute on function private.is_assigned_unit_lecturer(uuid) to anon,authenticated;

create table if not exists public.class_resources (
 id uuid primary key default gen_random_uuid(),
 faculty text not null,course text not null,
 year smallint not null check(year between 1 and 6),
 semester smallint not null check(semester between 1 and 3),
 unit_id uuid references public.class_units(id) on delete set null,
 unit_code text,
 title text not null check(length(trim(title)) between 2 and 160),
 category text not null check(category in ('lecture_notes','past_paper','cat','practical_report','assignment','revision','other')),
 original_name text not null,
 storage_path text not null unique,
 uploader_id text not null,
 status text not null default 'pending' check(status in ('pending','approved','rejected')),
 review_note text,
 reviewed_by text,
 reviewed_at timestamptz,
 created_at timestamptz not null default now()
);
create index if not exists class_resources_cohort_idx on public.class_resources(faculty,course,year,semester,status,created_at desc);
create index if not exists class_resources_unit_idx on public.class_resources(unit_id,created_at desc);
alter table public.class_resources enable row level security;
grant select,insert,update,delete on public.class_resources to anon,authenticated;

create or replace function private.can_view_class_resource(p_resource_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
 select exists(
  select 1 from public.class_resources r
  where r.id=p_resource_id and (
   r.uploader_id=(select auth.jwt()->>'sub')
   or (r.status='approved' and private.is_class_member(r.faculty,r.course,r.year,r.semester))
   or (r.status='pending' and private.is_class_rep(r.faculty,r.course,r.year,r.semester))
   or private.is_assigned_unit_lecturer(r.unit_id)
  )
 );
$$;
revoke all on function private.can_view_class_resource(uuid) from public;
grant execute on function private.can_view_class_resource(uuid) to anon,authenticated;

drop policy if exists class_resources_visible_to_members on public.class_resources;
create policy class_resources_visible_to_members on public.class_resources for select to anon,authenticated
using (private.can_view_class_resource(id));

drop policy if exists class_resources_student_upload on public.class_resources;
create policy class_resources_student_upload on public.class_resources for insert to anon,authenticated
with check (
 uploader_id=(select auth.jwt()->>'sub')
 and private.is_class_member(faculty,course,year,semester)
 and status='pending' and reviewed_by is null
 and (unit_id is null or exists(select 1 from public.class_units u where u.id=class_resources.unit_id and u.faculty=class_resources.faculty and u.course=class_resources.course and u.year=class_resources.year and u.semester=class_resources.semester))
);

drop policy if exists class_resources_lecturer_upload on public.class_resources;
create policy class_resources_lecturer_upload on public.class_resources for insert to anon,authenticated
with check (
 uploader_id=(select auth.jwt()->>'sub') and status='approved'
 and private.is_assigned_unit_lecturer(unit_id)
);

drop policy if exists class_resources_uploader_resubmit on public.class_resources;
create policy class_resources_uploader_resubmit on public.class_resources for update to anon,authenticated
using (uploader_id=(select auth.jwt()->>'sub') and status='rejected')
with check (uploader_id=(select auth.jwt()->>'sub') and status='pending' and reviewed_by is null and reviewed_at is null\n and private.is_class_member(faculty,course,year,semester)\n and (unit_id is null or exists(select 1 from public.class_units u where u.id=class_resources.unit_id and u.faculty=class_resources.faculty and u.course=class_resources.course and u.year=class_resources.year and u.semester=class_resources.semester)));

drop policy if exists class_resources_rep_review on public.class_resources;
create policy class_resources_rep_review on public.class_resources for update to anon,authenticated
using (uploader_id<>(select auth.jwt()->>'sub') and status='pending' and private.is_class_rep(faculty,course,year,semester))
with check (uploader_id<>(select auth.jwt()->>'sub') and status in ('approved','rejected')
 and reviewed_by=(select auth.jwt()->>'sub') and private.is_class_rep(faculty,course,year,semester));

drop policy if exists class_resources_uploader_delete on public.class_resources;
create policy class_resources_uploader_delete on public.class_resources for delete to anon,authenticated
using (uploader_id=(select auth.jwt()->>'sub') and status in ('pending','rejected'));

create or replace function private.can_read_class_resource_file(p_path text)
returns boolean language sql stable security definer set search_path = ''
as $$
 select exists(select 1 from public.class_resources r
  where r.storage_path=p_path and (
   r.uploader_id=(select auth.jwt()->>'sub')
   or (r.status='approved' and private.is_class_member(r.faculty,r.course,r.year,r.semester))
   or (r.status='pending' and private.is_class_rep(r.faculty,r.course,r.year,r.semester))
   or private.is_assigned_unit_lecturer(r.unit_id)
  ));
$$;
revoke all on function private.can_read_class_resource_file(text) from public;
grant execute on function private.can_read_class_resource_file(text) to anon,authenticated;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('class-resources','class-resources',false,20971520,array[
 'application/pdf','application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document',
 'application/vnd.ms-powerpoint','application/vnd.openxmlformats-officedocument.presentationml.presentation',
 'application/vnd.ms-excel','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
 'image/jpeg','image/png','image/webp','text/plain'
])
on conflict(id) do update set public=false,file_size_limit=excluded.file_size_limit,allowed_mime_types=excluded.allowed_mime_types;

drop policy if exists class_resource_file_upload_own on storage.objects;
create policy class_resource_file_upload_own on storage.objects for insert to anon,authenticated
with check(bucket_id='class-resources' and (storage.foldername(name))[1]=(select auth.jwt()->>'sub'));
drop policy if exists class_resource_file_read on storage.objects;
create policy class_resource_file_read on storage.objects for select to anon,authenticated
using(bucket_id='class-resources' and private.can_read_class_resource_file(name));
drop policy if exists class_resource_file_delete_own on storage.objects;
create policy class_resource_file_delete_own on storage.objects for delete to anon,authenticated
using(bucket_id='class-resources' and (storage.foldername(name))[1]=(select auth.jwt()->>'sub'));

-- Prevent a class representative from changing ownership or file metadata while reviewing.
create or replace function private.guard_class_resource_update()
returns trigger language plpgsql set search_path = ''
as $$
declare caller text := auth.jwt()->>'sub';
begin
 if old.uploader_id=caller and old.status='rejected' then
   if (to_jsonb(new)-array['title','category','original_name','storage_path','status','review_note','reviewed_by','reviewed_at'])
      is distinct from
      (to_jsonb(old)-array['title','category','original_name','storage_path','status','review_note','reviewed_by','reviewed_at']) then
     raise exception 'A resubmission cannot change the class, unit or uploader.';
   end if;
   return new;
 elsif old.uploader_id<>caller and old.status='pending'
   and private.is_class_rep(old.faculty,old.course,old.year,old.semester) then
   if (to_jsonb(new)-array['status','review_note','reviewed_by','reviewed_at'])
      is distinct from
      (to_jsonb(old)-array['status','review_note','reviewed_by','reviewed_at']) then
     raise exception 'A class representative can only approve or reject a pending upload.';
   end if;
   return new;
 end if;
 raise exception 'You are not allowed to edit this class resource.' using errcode='42501';
end;
$$;
drop trigger if exists class_resources_guard_update on public.class_resources;
create trigger class_resources_guard_update before update on public.class_resources
for each row execute function private.guard_class_resource_update();
