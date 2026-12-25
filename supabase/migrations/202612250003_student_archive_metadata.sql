-- Student-only refinements: unique student registration numbers and resource archive year.
create unique index if not exists profiles_registration_number_unique
on public.profiles (upper(trim(registration_number)))
where registration_number is not null and length(trim(registration_number))>0;

alter table public.class_resources
add column if not exists resource_year smallint
check (resource_year is null or resource_year between 2000 and 2100);
