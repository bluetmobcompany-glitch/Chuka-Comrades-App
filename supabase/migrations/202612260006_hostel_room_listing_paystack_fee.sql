-- Charge KSh 200 for every room included in a new or expanded hostel listing.
create table if not exists public.hostel_listing_payments (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.hostel_listings(id) on delete cascade,
  landlord_user_id text not null,
  reference text not null unique,
  room_count integer not null check (room_count > 0),
  amount_subunits integer not null check (amount_subunits > 0),
  currency text not null default 'KES' check (currency = 'KES'),
  status text not null default 'pending' check (status in ('pending','paid','failed')),
  authorization_url text,
  access_code text,
  paid_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists hostel_listing_payments_owner_idx
  on public.hostel_listing_payments(landlord_user_id, created_at desc);
create index if not exists hostel_listing_payments_listing_idx
  on public.hostel_listing_payments(listing_id, created_at desc);
alter table public.hostel_listing_payments enable row level security;
revoke all on public.hostel_listing_payments from anon, authenticated;
grant all on public.hostel_listing_payments to service_role;

-- Grandfather hostels already published before this fee was introduced.
insert into public.hostel_listing_payments
  (listing_id, landlord_user_id, reference, room_count, amount_subunits, status, paid_at)
select h.id, h.landlord_user_id, 'legacy-hostel-' || replace(h.id::text, '-', ''),
       greatest((select count(*)::integer from public.hostel_rooms r where r.hostel_id=h.id), 1),
       1, 'paid', now()
from public.hostel_listings h
where h.listing_status='published'
  and not exists (
    select 1 from public.hostel_listing_payments p
    where p.listing_id=h.id and p.status='paid'
  )
on conflict (reference) do nothing;

-- New listings must start hidden and can only become public after a paid room-count-matched transaction.
drop policy if exists hostel_listings_owner_insert on public.hostel_listings;
create policy hostel_listings_owner_insert on public.hostel_listings
for insert to authenticated
with check (
  landlord_user_id=auth.jwt()->>'sub'
  and listing_status='hidden'
  and exists(select 1 from public.landlord_applications a
    where a.user_id=auth.jwt()->>'sub' and a.status='approved')
);

drop policy if exists hostel_listings_owner_update on public.hostel_listings;
create policy hostel_listings_owner_update on public.hostel_listings
for update to authenticated
using (
  landlord_user_id=auth.jwt()->>'sub'
  and exists(select 1 from public.landlord_applications a
    where a.user_id=auth.jwt()->>'sub' and a.status='approved')
)
with check (
  landlord_user_id=auth.jwt()->>'sub'
  and exists(select 1 from public.landlord_applications a
    where a.user_id=auth.jwt()->>'sub' and a.status='approved')
  and (
    listing_status='hidden'
    or exists(
      select 1 from public.hostel_listing_payments p
      where p.listing_id=hostel_listings.id
        and p.landlord_user_id=hostel_listings.landlord_user_id
        and p.status='paid'
        and p.room_count=(select count(*)::integer from public.hostel_rooms r where r.hostel_id=hostel_listings.id)
    )
  )
);

-- A landlord must hide a published hostel before adding rooms. The new total room count
-- then invalidates the previous payment until the additional room fee has been paid.
drop policy if exists hostel_rooms_owner_all on public.hostel_rooms;
drop policy if exists hostel_rooms_owner_read on public.hostel_rooms;
drop policy if exists hostel_rooms_owner_insert on public.hostel_rooms;
drop policy if exists hostel_rooms_owner_update on public.hostel_rooms;
drop policy if exists hostel_rooms_owner_delete on public.hostel_rooms;
create policy hostel_rooms_owner_read on public.hostel_rooms
for select to authenticated
using (exists(
  select 1 from public.hostel_listings h
  where h.id=hostel_rooms.hostel_id and h.landlord_user_id=auth.jwt()->>'sub'
));
create policy hostel_rooms_owner_insert on public.hostel_rooms
for insert to authenticated
with check (exists(
  select 1 from public.hostel_listings h
  join public.landlord_applications a on a.user_id=h.landlord_user_id
  where h.id=hostel_rooms.hostel_id
    and h.landlord_user_id=auth.jwt()->>'sub'
    and h.listing_status='hidden'
    and a.status='approved'
));
create policy hostel_rooms_owner_update on public.hostel_rooms
for update to authenticated
using (exists(
  select 1 from public.hostel_listings h
  join public.landlord_applications a on a.user_id=h.landlord_user_id
  where h.id=hostel_rooms.hostel_id and h.landlord_user_id=auth.jwt()->>'sub' and a.status='approved'
))
with check (exists(
  select 1 from public.hostel_listings h
  join public.landlord_applications a on a.user_id=h.landlord_user_id
  where h.id=hostel_rooms.hostel_id and h.landlord_user_id=auth.jwt()->>'sub' and a.status='approved'
));
create policy hostel_rooms_owner_delete on public.hostel_rooms
for delete to authenticated
using (exists(
  select 1 from public.hostel_listings h
  join public.landlord_applications a on a.user_id=h.landlord_user_id
  where h.id=hostel_rooms.hostel_id and h.landlord_user_id=auth.jwt()->>'sub' and a.status='approved'
));

create or replace function public.complete_hostel_listing_payment(p_reference text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_payment public.hostel_listing_payments%rowtype;
  v_actual_rooms integer;
begin
  select * into v_payment
  from public.hostel_listing_payments
  where reference=p_reference
  for update;
  if not found then raise exception 'Hostel payment record was not found'; end if;
  if v_payment.status='paid' then
    return jsonb_build_object('success', true, 'listing_id', v_payment.listing_id, 'already_completed', true);
  end if;
  if v_payment.status <> 'pending' then raise exception 'This hostel payment is no longer pending'; end if;
  select count(*)::integer into v_actual_rooms
  from public.hostel_rooms where hostel_id=v_payment.listing_id;
  if v_actual_rooms <> v_payment.room_count then
    raise exception 'Room count changed after checkout was started. Start a new payment.';
  end if;
  update public.hostel_listing_payments set status='paid', paid_at=now() where id=v_payment.id;
  update public.hostel_listings
  set listing_status='published', updated_at=now()
  where id=v_payment.listing_id and landlord_user_id=v_payment.landlord_user_id;
  if not found then raise exception 'The hostel listing could not be published'; end if;
  return jsonb_build_object('success', true, 'listing_id', v_payment.listing_id);
end;
$$;
revoke all on function public.complete_hostel_listing_payment(text) from public, anon, authenticated;
grant execute on function public.complete_hostel_listing_payment(text) to service_role;
