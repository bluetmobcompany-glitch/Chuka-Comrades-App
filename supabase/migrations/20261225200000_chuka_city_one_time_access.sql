create table if not exists public.chuka_city_access (
  user_id text primary key,
  payment_reference text not null unique,
  amount_kes numeric(10,2) not null default 50.00 check (amount_kes = 50.00),
  paid_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create table if not exists public.chuka_city_payments (
  id uuid primary key default gen_random_uuid(),
  user_id text not null,
  reference text not null unique,
  amount_subunits integer not null default 5000 check (amount_subunits = 5000),
  currency text not null default 'KES' check (currency = 'KES'),
  status text not null default 'pending' check (status in ('pending','paid','failed','abandoned')),
  authorization_url text,
  access_code text,
  paid_at timestamptz,
  failure_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists chuka_city_payments_user_created_idx
  on public.chuka_city_payments(user_id, created_at desc);

alter table public.chuka_city_access enable row level security;
alter table public.chuka_city_payments enable row level security;

drop policy if exists "Users can read own Chuka City access" on public.chuka_city_access;
create policy "Users can read own Chuka City access"
  on public.chuka_city_access for select to authenticated
  using (user_id = (select auth.jwt()->>'sub'));

drop policy if exists "Users can read own Chuka City payments" on public.chuka_city_payments;
create policy "Users can read own Chuka City payments"
  on public.chuka_city_payments for select to authenticated
  using (user_id = (select auth.jwt()->>'sub'));

revoke insert, update, delete on public.chuka_city_access from anon, authenticated;
revoke insert, update, delete on public.chuka_city_payments from anon, authenticated;
grant select on public.chuka_city_access, public.chuka_city_payments to authenticated;
