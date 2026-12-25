create or replace function public.complete_chuka_city_payment(p_reference text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_payment public.chuka_city_payments%rowtype;
begin
  select * into v_payment
  from public.chuka_city_payments
  where reference = p_reference
  for update;

  if not found then
    raise exception 'Payment record not found';
  end if;

  if v_payment.status = 'paid' then
    return jsonb_build_object('success', true, 'already_completed', true);
  end if;

  if v_payment.status <> 'pending' then
    raise exception 'Payment is not pending';
  end if;

  insert into public.chuka_city_access(user_id, payment_reference, amount_kes, paid_at)
  values (v_payment.user_id, v_payment.reference, 50.00, now())
  on conflict (user_id) do nothing;

  update public.chuka_city_payments
  set status = 'paid', paid_at = now(), updated_at = now(), failure_reason = null
  where id = v_payment.id;

  return jsonb_build_object('success', true, 'already_completed', false);
end;
$$;

revoke all on function public.complete_chuka_city_payment(text) from public, anon, authenticated;
grant execute on function public.complete_chuka_city_payment(text) to service_role;
