-- Class representative roster visibility and class groups.
create policy "profiles_class_rep_roster_read"
on public.profiles for select to authenticated
using (private.is_class_rep(class_faculty, class_course, class_year, class_semester));

create table if not exists public.class_groups (
  id uuid primary key default gen_random_uuid(),
  faculty text not null,
  course text not null,
  year smallint not null check (year between 1 and 6),
  semester smallint not null check (semester between 1 and 3),
  name text not null check (length(trim(name)) between 2 and 80),
  description text,
  created_by text not null,
  created_at timestamptz not null default now()
);
create index if not exists class_groups_scope_idx
on public.class_groups (faculty, course, year, semester, created_at desc);

create table if not exists public.class_group_members (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.class_groups(id) on delete cascade,
  student_id text not null references public.profiles(id) on delete cascade,
  added_by text not null,
  created_at timestamptz not null default now(),
  unique (group_id, student_id)
);
create index if not exists class_group_members_student_idx on public.class_group_members (student_id);

alter table public.class_groups enable row level security;
alter table public.class_group_members enable row level security;
revoke all on table public.class_groups, public.class_group_members from anon, authenticated;
grant select, insert, update, delete on table public.class_groups to authenticated;
grant select, insert, delete on table public.class_group_members to authenticated;

create policy "class_groups_member_read" on public.class_groups for select to authenticated
using (private.is_class_member(faculty, course, year, semester));
create policy "class_groups_rep_insert" on public.class_groups for insert to authenticated
with check (created_by = (select auth.jwt() ->> 'sub') and private.is_class_rep(faculty, course, year, semester));
create policy "class_groups_rep_update" on public.class_groups for update to authenticated
using (private.is_class_rep(faculty, course, year, semester))
with check (created_by = (select auth.jwt() ->> 'sub') and private.is_class_rep(faculty, course, year, semester));
create policy "class_groups_rep_delete" on public.class_groups for delete to authenticated
using (private.is_class_rep(faculty, course, year, semester));

create policy "class_group_members_member_read" on public.class_group_members for select to authenticated
using (exists (select 1 from public.class_groups g where g.id = group_id and private.is_class_member(g.faculty, g.course, g.year, g.semester)));
create policy "class_group_members_rep_insert" on public.class_group_members for insert to authenticated
with check (
  added_by = (select auth.jwt() ->> 'sub')
  and exists (
    select 1 from public.class_groups g
    join public.profiles p on p.id = student_id
      and p.class_faculty = g.faculty and p.class_course = g.course
      and p.class_year = g.year and p.class_semester = g.semester
    where g.id = group_id and private.is_class_rep(g.faculty, g.course, g.year, g.semester)
  )
);
create policy "class_group_members_rep_delete" on public.class_group_members for delete to authenticated
using (exists (select 1 from public.class_groups g where g.id = group_id and private.is_class_rep(g.faculty, g.course, g.year, g.semester)));
