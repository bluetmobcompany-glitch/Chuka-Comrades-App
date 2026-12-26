create schema if not exists private;
create or replace function private.block_landlord_student_profile()
returns trigger language plpgsql security definer set search_path = pg_catalog, public
as $$
begin
  if exists (select 1 from public.landlord_applications la
    where la.user_id = new.id or lower(la.email) = lower(coalesce(new.email, ''))) then
    raise exception 'This account is registered for the Chuka landlord portal and cannot access student profiles.' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function private.block_landlord_student_profile() from public, anon, authenticated;
drop trigger if exists block_landlord_student_profile on public.profiles;
create trigger block_landlord_student_profile before insert or update on public.profiles
for each row execute function private.block_landlord_student_profile();
comment on function private.block_landlord_student_profile() is 'Prevents landlord-registered Firebase identities from creating or updating student profile rows.';