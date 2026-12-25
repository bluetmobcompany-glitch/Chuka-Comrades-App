create table if not exists public.soko_payments (
  id uuid primary key default gen_random_uuid(),
  user_id text not null,
  reference text not null unique,
  amount_subunits bigint not null check (amount_subunits > 0),
  currency text not null default 'KES' check (currency = 'KES'),
  listing_price_kes numeric(12,2) not null check (listing_price_kes > 0),
  fee_kes numeric(12,2) not null check (fee_kes > 0),
  listing_payload jsonb not null,
  status text not null default 'pending' check (status in ('pending','paid','failed','abandoned')),
  authorization_url text,
  access_code text,
  paystack_transaction_id bigint,
  listing_id uuid references public.soko_listings(id) on delete set null,
  failure_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  paid_at timestamptz
);

create index if not exists soko_payments_user_created_idx
  on public.soko_payments (user_id, created_at desc);
create index if not exists soko_payments_status_created_idx
  on public.soko_payments (status, created_at);

alter table public.soko_payments enable row level security;
revoke all on public.soko_payments from anon, authenticated;
grant select on public.soko_payments to authenticated;
grant all on public.soko_payments to service_role;

drop policy if exists soko_payments_owner_read on public.soko_payments;
create policy soko_payments_owner_read
  on public.soko_payments for select to authenticated
  using (user_id = (select auth.jwt() ->> 'sub'));

create or replace function public.complete_soko_listing_payment(p_reference text)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  payment_row public.soko_payments%rowtype;
  created_listing_id uuid;
begin
  select * into payment_row
  from public.soko_payments
  where reference = p_reference
  for update;

  if not found then
    raise exception 'Payment reference not found';
  end if;

  if payment_row.status = 'paid' and payment_row.listing_id is not null then
    return jsonb_build_object('success', true, 'already_completed', true, 'listing_id', payment_row.listing_id);
  end if;

  if payment_row.status <> 'pending' then
    raise exception 'Payment is not pending';
  end if;

  insert into public.soko_listings (
    seller_id, seller_name, seller_whatsapp, seller_phone,
    title, description, category, item_condition,
    price_kes, location, image_url, status
  ) values (
    payment_row.user_id,
    payment_row.listing_payload ->> 'seller_name',
    payment_row.listing_payload ->> 'seller_whatsapp',
    nullif(payment_row.listing_payload ->> 'seller_phone', ''),
    payment_row.listing_payload ->> 'title',
    coalesce(payment_row.listing_payload ->> 'description', ''),
    payment_row.listing_payload ->> 'category',
    payment_row.listing_payload ->> 'item_condition',
    (payment_row.listing_payload ->> 'price_kes')::numeric,
    payment_row.listing_payload ->> 'location',
    nullif(payment_row.listing_payload ->> 'image_url', ''),
    'active'
  ) returning id into created_listing_id;

  update public.soko_payments
  set status = 'paid',
      listing_id = created_listing_id,
      paid_at = now(),
      updated_at = now()
  where id = payment_row.id;

  return jsonb_build_object('success', true, 'already_completed', false, 'listing_id', created_listing_id);
end;
$$;

revoke all on function public.complete_soko_listing_payment(text) from public, anon, authenticated;
grant execute on function public.complete_soko_listing_payment(text) to service_role;
