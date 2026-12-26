
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to anon,authenticated;
alter table public.hostel_issues add column if not exists manager_note text;
alter table public.hostel_issues add column if not exists manager_reviewed_at timestamptz;
alter table public.hostel_issues add column if not exists manager_reviewed_by text;
create or replace function private.manager_hostel_overview() returns jsonb language plpgsql security definer set search_path=public,private as $$
declare v_email text:=lower(coalesce(auth.jwt()->>'email','')); v_result jsonb;
begin
 if v_email<>'barasasido@gmail.com' then raise exception 'Not authorised'; end if;
 select jsonb_build_object('summary',jsonb_build_object('hostels',(select count(*) from public.hostel_listings),'active_tenants',(select count(*) from public.hostel_tenancies where status='active'),'open_issues',(select count(*) from public.hostel_issues where status not in ('resolved','closed')),'escalated_issues',(select count(*) from public.hostel_issues where status='escalated'),'verified_payments_kes',(select coalesce(sum(amount_kes),0) from public.hostel_rent_transactions where status='verified' and transaction_type in ('booking_deposit','rent_payment'))),'issues',coalesce((select jsonb_agg(jsonb_build_object('id',i.id,'tenancy_id',i.tenancy_id,'student_name',t.student_name,'student_phone',t.student_phone,'landlord_user_id',i.landlord_user_id,'category',i.category,'subject',i.subject,'description',i.description,'status',i.status,'landlord_reply',i.landlord_reply,'manager_note',i.manager_note,'created_at',i.created_at,'hostel_name',h.name,'area',h.area,'room_number',r.room_number) order by i.created_at desc) from public.hostel_issues i join public.hostel_tenancies t on t.id=i.tenancy_id join public.hostel_listings h on h.id=t.hostel_id join public.hostel_rooms r on r.id=t.room_id),'[]'::jsonb)) into v_result;
 return v_result;
end;$$;
revoke all on function private.manager_hostel_overview() from public;
grant execute on function private.manager_hostel_overview() to anon,authenticated;
create or replace function private.manager_update_hostel_issue(p_issue_id uuid,p_status text,p_manager_note text default null) returns void language plpgsql security definer set search_path=public,private as $$
declare v_email text:=lower(coalesce(auth.jwt()->>'email',''));
begin
 if v_email<>'barasasido@gmail.com' then raise exception 'Not authorised'; end if;
 if p_status not in ('acknowledged','in_progress','waiting_for_student','resolved','closed','escalated') then raise exception 'Invalid issue status'; end if;
 update public.hostel_issues set status=p_status,manager_note=nullif(trim(coalesce(p_manager_note,'')),''),manager_reviewed_at=now(),manager_reviewed_by=auth.jwt()->>'sub',updated_at=now() where id=p_issue_id;
 if not found then raise exception 'Issue not found'; end if;
end;$$;
revoke all on function private.manager_update_hostel_issue(uuid,text,text) from public;
grant execute on function private.manager_update_hostel_issue(uuid,text,text) to anon,authenticated;
create or replace function public.manager_hostel_overview() returns jsonb language sql security invoker set search_path=public,private as $$ select private.manager_hostel_overview(); $$;
revoke all on function public.manager_hostel_overview() from public;
grant execute on function public.manager_hostel_overview() to anon,authenticated;
create or replace function public.manager_update_hostel_issue(p_issue_id uuid,p_status text,p_manager_note text default null) returns void language sql security invoker set search_path=public,private as $$ select private.manager_update_hostel_issue(p_issue_id,p_status,p_manager_note); $$;
revoke all on function public.manager_update_hostel_issue(uuid,text,text) from public;
grant execute on function public.manager_update_hostel_issue(uuid,text,text) to anon,authenticated;
