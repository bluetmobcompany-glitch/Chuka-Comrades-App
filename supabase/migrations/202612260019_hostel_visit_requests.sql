-- Hostel visit requests: students schedule a viewing without reserving a room.
alter table public.hostel_student_requests
 add column if not exists visit_date date,
 add column if not exists visit_time time,
 add column if not exists visit_response_note text,
 add column if not exists visit_confirmed_date date,
 add column if not exists visit_confirmed_time time;

create index if not exists hostel_student_requests_visit_schedule_idx
 on public.hostel_student_requests(landlord_user_id,visit_date,visit_time)
 where request_type='visit';

drop policy if exists hostel_requests_student_read_own on public.hostel_student_requests;
create policy hostel_requests_student_read_own
 on public.hostel_student_requests for select to anon,authenticated
 using (student_user_id=auth.jwt()->>'sub');

grant select,insert,update on public.hostel_student_requests to anon,authenticated;
