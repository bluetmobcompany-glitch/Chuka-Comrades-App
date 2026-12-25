drop policy if exists soko_listings_owner_insert on public.soko_listings;
revoke insert on public.soko_listings from anon, authenticated;
grant insert on public.soko_listings to service_role;

create or replace function public.block_soko_listing_price_change()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  if new.price_kes is distinct from old.price_kes then
    raise exception 'Listing price cannot be changed after payment. Delete the listing and create a new one.';
  end if;
  return new;
end;
$$;

drop trigger if exists soko_listing_price_immutable on public.soko_listings;
create trigger soko_listing_price_immutable
before update of price_kes on public.soko_listings
for each row execute function public.block_soko_listing_price_change();

revoke all on function public.block_soko_listing_price_change() from public, anon, authenticated;
