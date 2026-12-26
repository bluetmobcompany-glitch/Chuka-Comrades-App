create or replace function private.manager_hostel_overview()
returns jsonb language plpgsql security definer set search_path to 'public','private'
as $function$
declare v_email text:=lower(coalesce(auth.jwt()->>'email',''));v_result jsonb;
begin
 if v_email<>'barasasido@gmail.com' then raise exception 'Not authorised';end if;
 select jsonb_build_object(
  'summary',jsonb_build_object(
   'hostels',(select count(*) from public.hostel_listings),
   'active_tenants',(select count(*) from public.hostel_tenancies where status='active'),
   'open_issues',(select count(*) from public.hostel_issues where status not in ('resolved','closed')),
   'escalated_issues',(select count(*) from public.hostel_issues where status='escalated'),
   'verified_payments_kes',(select coalesce(sum(amount_kes),0) from public.hostel_rent_transactions where status='verified' and transaction_type in ('booking_deposit','rent_payment'))
  ),
  'issues',coalesce((
   select jsonb_agg(jsonb_build_object(
    'id',i.id,'tenancy_id',i.tenancy_id,'student_name',t.student_name,'student_phone',t.student_phone,
    'reporter_name',coalesce(i.reported_by_name,t.student_name),
    'reporter_phone',case when i.reported_by_user_id is not null and i.reported_by_user_id<>t.student_user_id then i.reported_by_phone else t.student_phone end,
    'is_roommate_report',(i.reported_by_user_id is not null and i.reported_by_user_id<>t.student_user_id),
    'landlord_user_id',i.landlord_user_id,'category',i.category,'subject',i.subject,
    'description',i.description,'status',i.status,'landlord_reply',i.landlord_reply,
    'manager_note',mn.manager_note,'created_at',i.created_at,
    'hostel_name',h.name,'area',h.area,'room_number',r.room_number
   ) order by i.created_at desc)
   from public.hostel_issues i
   join public.hostel_tenancies t on t.id=i.tenancy_id
   join public.hostel_listings h on h.id=t.hostel_id
   join public.hostel_rooms r on r.id=t.room_id
   left join private.hostel_issue_manager_notes mn on mn.issue_id=i.id
  ),'[]'::jsonb)
 ) into v_result;
 return v_result;
end;
$function$;