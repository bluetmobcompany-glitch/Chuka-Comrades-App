alter table public.landlord_applications
  add column if not exists reviewed_by_email text;

create index if not exists landlord_applications_reviewed_idx
  on public.landlord_applications(status, reviewed_at desc);

alter table public.landlord_applications enable row level security;
revoke all on public.landlord_applications from anon, authenticated;
