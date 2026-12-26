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

-- Include visit in the request types accepted by the original table constraint.
alter table public.hostel_student_requests
 drop constraint if exists hostel_student_requests_request_type_check;
alter table public.hostel_student_requests
 add constraint hostel_student_requests_request_type_check
 check (request_type = any (array['room_enquiry'::text,'booking'::text,'maintenance'::text,'other'::text,'visit'::text]));

alter table public.hostel_student_requests
 drop constraint if exists hostel_student_requests_visit_schedule_required;
alter table public.hostel_student_requests
 add constraint hostel_student_requests_visit_schedule_required
 check (request_type <> 'visit' or (visit_date is not null and visit_time is not null));

create or replace function private.validate_hostel_visit_request()
returns trigger language plpgsql set search_path=public,private as $$
begin
 if new.request_type='visit' then
  if new.visit_date is null or new.visit_time is null then
   raise exception 'Choose a preferred visit date and time.';
  end if;
  if new.visit_date<current_date then
   raise exception 'Visit date cannot be in the past.';
  end if;
 end if;
 return new;
end $$;
drop trigger if exists hostel_visit_request_validate on public.hostel_student_requests;
create trigger hostel_visit_request_validate
 before insert or update of request_type,visit_date,visit_time on public.hostel_student_requests
 for each row execute function private.validate_hostel_visit_request();
