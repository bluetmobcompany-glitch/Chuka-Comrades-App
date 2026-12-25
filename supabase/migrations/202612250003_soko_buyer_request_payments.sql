create table if not exists public.soko_request_usage (
  buyer_phone text primary key,
  free_requests_used integer not null default 0 check (free_requests_used between 0 and 5),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.soko_request_payments (
  id uuid primary key default gen_random_uuid(),
  user_id text not null,
  buyer_phone text not null,
  reference text not null unique,
  amount_subunits bigint not null default 2000 check (amount_subunits = 2000),
  currency text not null default 'KES' check (currency = 'KES'),
  request_payload jsonb not null,
  status text not null default 'pending' check (status in ('pending','paid','failed','abandoned')),
  authorization_url text,
  access_code text,
  paystack_transaction_id bigint,
  request_id uuid references public.soko_requests(id) on delete set null,
  failure_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  paid_at timestamptz
);

create index if not exists soko_request_payments_user_created_idx on public.soko_request_payments (user_id, created_at desc);
create index if not exists soko_request_payments_status_created_idx on public.soko_request_payments (status, created_at);

alter table public.soko_request_usage enable row level security;
alter table public.soko_request_payments enable row level security;
revoke all on public.soko_request_usage from anon, authenticated;
revoke all on public.soko_request_payments from anon, authenticated;
grant all on public.soko_request_usage to service_role;
grant all on public.soko_request_payments to service_role;
grant select on public.soko_request_payments to authenticated;

drop policy if exists soko_request_payments_owner_read on public.soko_request_payments;
create policy soko_request_payments_owner_read on public.soko_request_payments
  for select to authenticated using (user_id = (select auth.jwt() ->> 'sub'));

drop policy if exists soko_requests_owner_insert on public.soko_requests;
revoke insert on public.soko_requests from anon, authenticated;
grant insert on public.soko_requests to service_role;

create or replace function public.submit_soko_request(p_user_id text, p_buyer_phone text, p_reference text, p_payload jsonb)
returns jsonb language plpgsql security invoker set search_path = public
as $$
declare
  used_count integer;
  created_request public.soko_requests%rowtype;
begin
  if p_user_id is null or length(p_user_id) = 0 or p_buyer_phone !~ '^254[17][0-9]{8}$' then
    raise exception 'Invalid buyer identity';
  end if;
  insert into public.soko_request_usage (buyer_phone, free_requests_used)
  values (p_buyer_phone, 0) on conflict (buyer_phone) do nothing;
  select free_requests_used into used_count from public.soko_request_usage
  where buyer_phone = p_buyer_phone for update;

  if used_count < 5 then
    update public.soko_request_usage set free_requests_used = free_requests_used + 1, updated_at = now()
    where buyer_phone = p_buyer_phone;
    insert into public.soko_requests (buyer_id,buyer_name,buyer_phone,buyer_whatsapp,title,description,category,location)
    values (p_user_id,left(coalesce(p_payload ->> 'buyer_name','Chuka Comrade'),100),p_buyer_phone,
      p_payload ->> 'buyer_whatsapp',left(p_payload ->> 'title',120),
      left(coalesce(p_payload ->> 'description',''),2000),p_payload ->> 'category',
      left(coalesce(p_payload ->> 'location','Chuka'),100))
    returning * into created_request;
    return jsonb_build_object('success',true,'requires_payment',false,'request',to_jsonb(created_request),
      'free_requests_used',used_count + 1,'free_requests_remaining',4 - used_count);
  end if;

  insert into public.soko_request_payments (user_id,buyer_phone,reference,amount_subunits,currency,request_payload,status)
  values (p_user_id,p_buyer_phone,p_reference,2000,'KES',p_payload,'pending');
  return jsonb_build_object('success',true,'requires_payment',true,'reference',p_reference,
    'amount_kes',20,'free_requests_used',used_count,'free_requests_remaining',0);
end;
$$;

create or replace function public.complete_soko_request_payment(p_reference text)
returns jsonb language plpgsql security invoker set search_path = public
as $$
declare
  payment_row public.soko_request_payments%rowtype;
  created_request_id uuid;
begin
  select * into payment_row from public.soko_request_payments where reference = p_reference for update;
  if not found then raise exception 'Request payment reference not found'; end if;
  if payment_row.status = 'paid' and payment_row.request_id is not null then
    return jsonb_build_object('success',true,'already_completed',true,'request_id',payment_row.request_id);
  end if;
  if payment_row.status <> 'pending' then raise exception 'Request payment is not pending'; end if;
  insert into public.soko_requests (buyer_id,buyer_name,buyer_phone,buyer_whatsapp,title,description,category,location)
  values (payment_row.user_id,left(coalesce(payment_row.request_payload ->> 'buyer_name','Chuka Comrade'),100),
    payment_row.buyer_phone,payment_row.request_payload ->> 'buyer_whatsapp',
    left(payment_row.request_payload ->> 'title',120),
    left(coalesce(payment_row.request_payload ->> 'description',''),2000),
    payment_row.request_payload ->> 'category',
    left(coalesce(payment_row.request_payload ->> 'location','Chuka'),100))
  returning id into created_request_id;
  update public.soko_request_payments set status='paid',request_id=created_request_id,paid_at=now(),updated_at=now()
  where id=payment_row.id;
  return jsonb_build_object('success',true,'already_completed',false,'request_id',created_request_id);
end;
$$;

revoke all on function public.submit_soko_request(text,text,text,jsonb) from public,anon,authenticated;
revoke all on function public.complete_soko_request_payment(text) from public,anon,authenticated;
grant execute on function public.submit_soko_request(text,text,text,jsonb) to service_role;
grant execute on function public.complete_soko_request_payment(text) to service_role;
