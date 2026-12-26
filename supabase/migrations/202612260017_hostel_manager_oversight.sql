
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to anon,authenticated;
create table if not exists private.hostel_issue_manager_notes(issue_id uuid primary key references public.hostel_issues(id) on delete cascade,manager_note text,reviewed_at timestamptz not null default now(),reviewed_by text not null);
alter table private.hostel_issue_manager_notes enable row level security;
revoke all on private.hostel_issue_manager_notes from public,anon,authenticated;
create or replace function private.manager_hostel_overview() returns jsonb language plpgsql security definer set search_path=public,private as $$
declare v_email text:=lower(coalesce(auth.jwt()->>'email','')); v_result jsonb;
begin
 if v_email<>'barasasido@gmail.com' then raise exception 'Not authorised'; end if;
 select jsonb_build_object('summary',jsonb_build_object('hostels',(select count(*) from public.hostel_listings),'active_tenants',(select count(*) from public.hostel_tenancies where status='active'),'open_issues',(select count(*) from public.hostel_issues where status not in ('resolved','closed')),'escalated_issues',(select count(*) from public.hostel_issues where status='escalated'),'verified_payments_kes',(select coalesce(sum(amount_kes),0) from public.hostel_rent_transactions where status='verified' and transaction_type in ('booking_deposit','rent_payment'))),'issues',coalesce((select jsonb_agg(jsonb_build_object('id',i.id,'tenancy_id',i.tenancy_id,'student_name',t.student_name,'student_phone',t.student_phone,'landlord_user_id',i.landlord_user_id,'category',i.category,'subject',i.subject,'description',i.description,'status',i.status,'landlord_reply',i.landlord_reply,'manager_note',mn.manager_note,'created_at',i.created_at,'hostel_name',h.name,'area',h.area,'room_number',r.room_number) order by i.created_at desc) from public.hostel_issues i join public.hostel_tenancies t on t.id=i.tenancy_id join public.hostel_listings h on h.id=t.hostel_id join public.hostel_rooms r on r.id=t.room_id left join private.hostel_issue_manager_notes mn on mn.issue_id=i.id),'[]'::jsonb)) into v_result;
 return v_result;
end;$$;
revoke all on function private.manager_hostel_overview() from public;
grant execute on function private.manager_hostel_overview() to anon,authenticated;
create or replace function private.manager_update_hostel_issue(p_issue_id uuid,p_status text,p_manager_note text default null) returns void language plpgsql security definer set search_path=public,private as $$
declare v_email text:=lower(coalesce(auth.jwt()->>'email',''));v_uid text:=auth.jwt()->>'sub';
begin
 if v_email<>'barasasido@gmail.com' then raise exception 'Not authorised'; end if;
 if p_status not in ('acknowledged','in_progress','waiting_for_student','resolved','closed','escalated') then raise exception 'Invalid issue status'; end if;
 update public.hostel_issues set status=p_status,updated_at=now() where id=p_issue_id;
 if not found then raise exception 'Issue not found'; end if;
 insert into private.hostel_issue_manager_notes(issue_id,manager_note,reviewed_at,reviewed_by) values(p_issue_id,nullif(trim(coalesce(p_manager_note,'')),''),now(),v_uid) on conflict(issue_id) do update set manager_note=excluded.manager_note,reviewed_at=excluded.reviewed_at,reviewed_by=excluded.reviewed_by;
end;$;
revoke all on function private.manager_update_hostel_issue(uuid,text,text) from public;
grant execute on function private.manager_update_hostel_issue(uuid,text,text) to anon,authenticated;
create or replace function public.manager_hostel_overview() returns jsonb language sql security invoker set search_path=public,private as $$ select private.manager_hostel_overview(); $$;
revoke all on function public.manager_hostel_overview() from public;
grant execute on function public.manager_hostel_overview() to anon,authenticated;
create or replace function public.manager_update_hostel_issue(p_issue_id uuid,p_status text,p_manager_note text default null) returns void language sql security invoker set search_path=public,private as $$ select private.manager_update_hostel_issue(p_issue_id,p_status,p_manager_note); $$;
revoke all on function public.manager_update_hostel_issue(uuid,text,text) from public;
grant execute on function public.manager_update_hostel_issue(uuid,text,text) to anon,authenticated;

-- Keep rent periods and due dates consistent; booking deposits and verified rent
-- payments both reduce the rent balance. Chuka Comrades never collects the funds.
create or replace function public.set_hostel_tenancy_due_date()
returns trigger language plpgsql set search_path=public as $$
declare v_months integer;
begin
 if new.next_due_date is null then
  v_months:=case lower(new.rent_period) when 'monthly' then 1 when 'semester' then 6 when 'yearly' then 12 else 1 end;
  new.next_due_date:=(new.move_in_date + make_interval(months=>v_months))::date;
 end if;
 return new;
end;$$;
drop trigger if exists trg_hostel_tenancy_due_date on public.hostel_tenancies;
create trigger trg_hostel_tenancy_due_date before insert or update of move_in_date,rent_period,next_due_date on public.hostel_tenancies for each row execute function public.set_hostel_tenancy_due_date();
update public.hostel_tenancies set next_due_date=(move_in_date + make_interval(months=>case lower(rent_period) when 'monthly' then 1 when 'semester' then 6 when 'yearly' then 12 else 1 end))::date where next_due_date is null;
create or replace function public.hostel_tenancy_balance(p_tenancy_id uuid)
returns jsonb language plpgsql security invoker set search_path=public as $$
declare v_t public.hostel_tenancies%rowtype;v_paid bigint:=0;v_period_months integer;v_months_since_due integer:=0;v_periods_due integer:=1;v_due bigint:=0;
begin
 select * into v_t from public.hostel_tenancies where id=p_tenancy_id;
 if not found then raise exception 'Rent account not found or access denied';end if;
 v_period_months:=case lower(v_t.rent_period) when 'monthly' then 1 when 'semester' then 6 when 'yearly' then 12 else 1 end;
 if v_t.status='active' and current_date>=coalesce(v_t.next_due_date,(v_t.move_in_date+make_interval(months=>v_period_months))::date) then
  v_months_since_due:=(extract(year from age(current_date,v_t.next_due_date))::integer*12)+extract(month from age(current_date,v_t.next_due_date))::integer;
  v_periods_due:=2+floor(v_months_since_due::numeric/v_period_months)::integer;
 end if;
 if v_t.status='active' then v_due:=v_t.rent_kes::bigint*v_periods_due;end if;
 select coalesce(sum(amount_kes),0) into v_paid from public.hostel_rent_transactions where tenancy_id=p_tenancy_id and status='verified' and transaction_type in ('booking_deposit','rent_payment');
 return jsonb_build_object('tenancy_id',v_t.id,'rent_kes',v_t.rent_kes,'rent_period',v_t.rent_period,'periods_due',case when v_t.status='active' then v_periods_due else 0 end,'total_rent_due_kes',v_due,'verified_payments_kes',v_paid,'balance_due_kes',greatest(v_due-v_paid,0),'credit_balance_kes',greatest(v_paid-v_due,0),'next_due_date',v_t.next_due_date,'status',v_t.status);
end;$$;
revoke all on function public.hostel_tenancy_balance(uuid) from public;
grant execute on function public.hostel_tenancy_balance(uuid) to anon,authenticated;

-- Students may escalate their own unresolved issue to the Accommodation Manager.
-- The function changes only the status; students cannot edit landlord replies or case records.
create or replace function private.student_escalate_hostel_issue(p_issue_id uuid)
returns void language plpgsql security definer set search_path=public as $$
declare v_uid text:=auth.jwt()->>'sub';
begin
 if v_uid is null then raise exception 'Sign in is required';end if;
 update public.hostel_issues set status='escalated',updated_at=now()
 where id=p_issue_id and student_user_id=v_uid and status not in ('resolved','closed');
 if not found then raise exception 'Issue not found, already closed, or not owned by this student';end if;
end;$$;
revoke all on function private.student_escalate_hostel_issue(uuid) from public;
grant execute on function private.student_escalate_hostel_issue(uuid) to anon,authenticated;
create or replace function public.student_escalate_hostel_issue(p_issue_id uuid)
returns void language sql security invoker set search_path=public,private as $$ select private.student_escalate_hostel_issue(p_issue_id); $$;
revoke all on function public.student_escalate_hostel_issue(uuid) from public;
grant execute on function public.student_escalate_hostel_issue(uuid) to anon,authenticated;
