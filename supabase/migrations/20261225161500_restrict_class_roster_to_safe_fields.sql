-- Restrict class roster access to a representative-only function returning safe fields.
drop policy if exists "profiles_class_rep_roster_read" on public.profiles;

create or replace function public.get_class_roster()
returns table (id text, display_name text, registration_number text)
language plpgsql stable security definer set search_path = ''
as $function$
declare
  class_row record;
begin
  select p.class_faculty, p.class_course, p.class_year, p.class_semester
    into class_row
  from public.profiles p
  where p.id = (select auth.jwt() ->> 'sub')
    and p.class_rep_verified = true;

  if not found or not private.is_class_rep(class_row.class_faculty, class_row.class_course, class_row.class_year, class_row.class_semester) then
    raise exception 'Only the class representative can view this roster';
  end if;

  return query
  select p.id, p.display_name, p.registration_number
  from public.profiles p
  where p.class_faculty = class_row.class_faculty
    and p.class_course = class_row.class_course
    and p.class_year = class_row.class_year
    and p.class_semester = class_row.class_semester
  order by p.display_name nulls last, p.registration_number nulls last;
end;
$function$;
revoke execute on function public.get_class_roster() from public, anon;
grant execute on function public.get_class_roster() to authenticated;

create or replace function private.can_add_class_group_member(p_group_id uuid, p_student_id text)
returns boolean
language sql stable security definer set search_path = ''
as $function$
  select exists (
    select 1 from public.class_groups g
    join public.profiles p on p.id = p_student_id
      and p.class_faculty = g.faculty and p.class_course = g.course
      and p.class_year = g.year and p.class_semester = g.semester
    where g.id = p_group_id and private.is_class_rep(g.faculty, g.course, g.year, g.semester)
  );
$function$;
revoke execute on function private.can_add_class_group_member(uuid, text) from public, anon;
grant execute on function private.can_add_class_group_member(uuid, text) to authenticated;

drop policy if exists "class_group_members_rep_insert" on public.class_group_members;
create policy "class_group_members_rep_insert" on public.class_group_members for insert to authenticated
with check (added_by = (select auth.jwt() ->> 'sub') and private.can_add_class_group_member(group_id, student_id));

-- Group membership IDs are visible only to the class representative.
drop policy if exists "class_group_members_member_read" on public.class_group_members;
create policy "class_group_members_rep_read" on public.class_group_members for select to authenticated
using (exists (select 1 from public.class_groups g where g.id = group_id and private.is_class_rep(g.faculty, g.course, g.year, g.semester)));
