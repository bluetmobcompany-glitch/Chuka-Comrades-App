create or replace function public.get_published_hostel_landlord_contacts(p_hostel_ids uuid[])
returns table (
  hostel_id uuid,
  landlord_name text,
  landlord_whatsapp text
)
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select h.id,
         p.display_name,
         coalesce(
           nullif(regexp_replace(coalesce(p.whatsapp, ''), '[[:space:]]', '', 'g'), ''),
           nullif(regexp_replace(coalesce(p.phone, ''), '[[:space:]]', '', 'g'), '')
         )
  from public.hostel_listings h
  left join public.profiles p on p.id = h.landlord_user_id
  where h.listing_status = 'published'
    and h.id = any(coalesce(p_hostel_ids, '{}'::uuid[]));
$$;

revoke all on function public.get_published_hostel_landlord_contacts(uuid[]) from public;
grant execute on function public.get_published_hostel_landlord_contacts(uuid[]) to anon, authenticated;
