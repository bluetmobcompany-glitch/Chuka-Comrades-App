-- Chuka Events & Clubs foundation
create table if not exists public.events (
 id uuid primary key default gen_random_uuid(),
 organiser_id text not null,
 title text not null check (char_length(title) between 3 and 140),
 summary text not null default '' check (char_length(summary)<=300),
 description text not null default '',
 category text not null default 'Social',
 venue text not null,
 starts_at timestamptz not null,
 ends_at timestamptz,
 cover_image_url text,
 entry_mode text not null check (entry_mode in ('free','paid')),
 visibility text not null default 'public' check (visibility in ('public','chuka_students','invite_only')),
 status text not null default 'draft' check (status in ('draft','activation_pending','published','cancelled','postponed','completed','hidden')),
 activation_payment_reference text unique,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create index if not exists events_public_start_idx on public.events(starts_at) where status='published' and visibility='public';
create index if not exists events_organiser_idx on public.events(organiser_id,created_at desc);
create table if not exists public.event_ticket_types (
 id uuid primary key default gen_random_uuid(), event_id uuid not null references public.events(id) on delete cascade,
 name text not null, description text not null default '', price_kes numeric(12,2) not null check(price_kes>0),
 quantity integer check(quantity is null or quantity>0), sales_start timestamptz, sales_end timestamptz, created_at timestamptz not null default now()
);
create table if not exists public.clubs (
 id uuid primary key default gen_random_uuid(), owner_user_id text not null,
 name text not null check(char_length(name) between 3 and 120), slug text not null unique,
 category text not null default 'General', description text not null default '', objectives text not null default '',
 logo_url text, cover_image_url text, contact_email text, contact_phone text, meeting_schedule text,
 membership_fee_kes numeric(12,2) not null default 0 check(membership_fee_kes>=0),
 membership_fee_period text not null default 'one_time' check(membership_fee_period in ('one_time','semester','academic_year')),
 is_public boolean not null default true, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table if not exists public.club_members (
 id uuid primary key default gen_random_uuid(), club_id uuid not null references public.clubs(id) on delete cascade,
 user_id text not null, membership_status text not null default 'active' check(membership_status in ('pending_payment','active','suspended','left')),
 show_in_public_directory boolean not null default false, joined_at timestamptz not null default now(), unique(club_id,user_id)
);
create table if not exists public.club_leadership (
 id uuid primary key default gen_random_uuid(), club_id uuid not null references public.clubs(id) on delete cascade,
 user_id text not null, position_title text not null, permissions jsonb not null default '{}'::jsonb,
 term_start date, term_end date, active boolean not null default true, appointed_by text not null, created_at timestamptz not null default now()
);
create table if not exists public.event_staff (
 id uuid primary key default gen_random_uuid(), event_id uuid not null references public.events(id) on delete cascade,
 user_id text not null, role text not null default 'scanner' check(role in ('scanner','gate_manager','event_manager')),
 gate_name text, active boolean not null default true, invited_by text not null, created_at timestamptz not null default now(), unique(event_id,user_id)
);
create table if not exists public.event_tickets (
 id uuid primary key default gen_random_uuid(), event_id uuid not null references public.events(id) on delete cascade,
 ticket_type_id uuid not null references public.event_ticket_types(id), buyer_user_id text,
 attendee_name text not null, attendee_email text, attendee_phone text, ticket_code text not null unique,
 qr_token_hash text not null unique, amount_paid_kes numeric(12,2) not null,
 platform_commission_kes numeric(12,2) not null default 0, paystack_fee_kes numeric(12,2) not null default 0,
 status text not null default 'pending_payment' check(status in ('pending_payment','valid','used','refunded','cancelled','transferred')),
 checked_in_at timestamptz, checked_in_by text, created_at timestamptz not null default now()
);
create table if not exists public.event_ticket_scans (
 id uuid primary key default gen_random_uuid(), ticket_id uuid not null references public.event_tickets(id),
 event_id uuid not null references public.events(id), attendant_user_id text not null, gate_name text,
 scan_result text not null check(scan_result in ('accepted','duplicate','invalid','refunded')), scanned_at timestamptz not null default now()
);
create table if not exists public.event_discount_codes (
 id uuid primary key default gen_random_uuid(), event_id uuid not null references public.events(id) on delete cascade,
 code text not null, discount_type text not null check(discount_type in ('percentage','fixed')),
 discount_value numeric(12,2) not null check(discount_value>0), usage_limit integer, uses_count integer not null default 0,
 starts_at timestamptz, ends_at timestamptz, active boolean not null default true, unique(event_id,code)
);
create table if not exists public.event_ticket_transfers (
 id uuid primary key default gen_random_uuid(), ticket_id uuid not null references public.event_tickets(id),
 from_user_id text not null, to_email text, to_phone text, to_user_id text,
 status text not null default 'pending' check(status in ('pending','accepted','declined','expired','cancelled')),
 expires_at timestamptz, created_at timestamptz not null default now(), accepted_at timestamptz
);
create table if not exists public.event_refund_requests (
 id uuid primary key default gen_random_uuid(), ticket_id uuid not null references public.event_tickets(id),
 requester_user_id text not null, reason text, status text not null default 'requested' check(status in ('requested','approved','rejected','processing','refunded')),
 refund_amount_kes numeric(12,2), reviewed_by text, created_at timestamptz not null default now(), reviewed_at timestamptz
);
do $$
declare t text;
begin
 foreach t in array array['events','event_ticket_types','clubs','club_members','club_leadership','event_staff','event_tickets','event_ticket_scans','event_discount_codes','event_ticket_transfers','event_refund_requests']
 loop execute format('alter table public.%I enable row level security',t); end loop;
end $$;
revoke all on public.events,public.event_ticket_types,public.clubs,public.club_members,public.club_leadership,public.event_staff,public.event_tickets,public.event_ticket_scans,public.event_discount_codes,public.event_ticket_transfers,public.event_refund_requests from anon,authenticated;
grant select on public.events,public.event_ticket_types to anon,authenticated;
grant select (id,name,slug,category,description,objectives,logo_url,cover_image_url,contact_email,contact_phone,meeting_schedule,membership_fee_kes,membership_fee_period,is_public,created_at,updated_at) on public.clubs to anon,authenticated;
grant select on public.club_members,public.club_leadership to authenticated;
grant insert,update,delete on public.events,public.event_ticket_types,public.clubs,public.club_members,public.club_leadership,public.event_staff,public.event_discount_codes to authenticated;
grant select on public.event_staff,public.event_tickets,public.event_ticket_scans,public.event_discount_codes,public.event_ticket_transfers,public.event_refund_requests to authenticated;
create policy events_public_read on public.events for select to anon,authenticated using(status='published' and visibility='public');
create policy events_owner_read on public.events for select to authenticated using(organiser_id=(select auth.jwt()->>'sub'));
create policy events_owner_insert on public.events for insert to authenticated with check(organiser_id=(select auth.jwt()->>'sub') and (entry_mode='paid' or status<>'published'));
create policy events_owner_update on public.events for update to authenticated using(organiser_id=(select auth.jwt()->>'sub')) with check(organiser_id=(select auth.jwt()->>'sub') and (entry_mode='paid' or status<>'published'));
create policy events_owner_delete on public.events for delete to authenticated using(organiser_id=(select auth.jwt()->>'sub'));
create policy ticket_types_public_read on public.event_ticket_types for select to anon,authenticated using(exists(select 1 from public.events e where e.id=event_id and e.status='published' and e.visibility='public'));
create policy ticket_types_owner_manage on public.event_ticket_types for all to authenticated using(exists(select 1 from public.events e where e.id=event_id and e.organiser_id=(select auth.jwt()->>'sub'))) with check(exists(select 1 from public.events e where e.id=event_id and e.organiser_id=(select auth.jwt()->>'sub')));
create policy clubs_public_read on public.clubs for select to anon,authenticated using(is_public=true);
create policy clubs_owner_read on public.clubs for select to authenticated using(owner_user_id=(select auth.jwt()->>'sub'));
create policy clubs_owner_insert on public.clubs for insert to authenticated with check(owner_user_id=(select auth.jwt()->>'sub'));
create policy clubs_owner_update on public.clubs for update to authenticated using(owner_user_id=(select auth.jwt()->>'sub')) with check(owner_user_id=(select auth.jwt()->>'sub'));
create policy clubs_owner_delete on public.clubs for delete to authenticated using(owner_user_id=(select auth.jwt()->>'sub'));
create policy club_members_directory_read on public.club_members for select to anon,authenticated using(membership_status='active' and show_in_public_directory=true and exists(select 1 from public.clubs c where c.id=club_id and c.is_public=true));
create policy club_members_self_read on public.club_members for select to authenticated using(user_id=(select auth.jwt()->>'sub'));
create policy club_members_free_join on public.club_members for insert to authenticated with check(user_id=(select auth.jwt()->>'sub') and exists(select 1 from public.clubs c where c.id=club_id and c.membership_fee_kes=0));
create policy club_members_visibility_update on public.club_members for update to authenticated using(user_id=(select auth.jwt()->>'sub')) with check(user_id=(select auth.jwt()->>'sub') and exists(select 1 from public.clubs c where c.id=club_id and c.membership_fee_kes=0));
create policy club_leadership_public_read on public.club_leadership for select to anon,authenticated using(active=true and exists(select 1 from public.clubs c where c.id=club_id and c.is_public=true));
create policy club_leadership_owner_manage on public.club_leadership for all to authenticated using(exists(select 1 from public.clubs c where c.id=club_id and c.owner_user_id=(select auth.jwt()->>'sub'))) with check(exists(select 1 from public.clubs c where c.id=club_id and c.owner_user_id=(select auth.jwt()->>'sub')));
create policy event_staff_owner_manage on public.event_staff for all to authenticated using(exists(select 1 from public.events e where e.id=event_id and e.organiser_id=(select auth.jwt()->>'sub'))) with check(exists(select 1 from public.events e where e.id=event_id and e.organiser_id=(select auth.jwt()->>'sub')));
create policy event_staff_owner_or_self_read on public.event_staff for select to authenticated using(user_id=(select auth.jwt()->>'sub') or exists(select 1 from public.events e where e.id=event_id and e.organiser_id=(select auth.jwt()->>'sub')));
create policy event_tickets_read on public.event_tickets for select to authenticated using(buyer_user_id=(select auth.jwt()->>'sub') or exists(select 1 from public.events e where e.id=event_id and e.organiser_id=(select auth.jwt()->>'sub')) or exists(select 1 from public.event_staff s where s.event_id=event_id and s.user_id=(select auth.jwt()->>'sub') and s.active=true));
create policy event_scans_read on public.event_ticket_scans for select to authenticated using(attendant_user_id=(select auth.jwt()->>'sub') or exists(select 1 from public.events e where e.id=event_id and e.organiser_id=(select auth.jwt()->>'sub')));
create policy event_discounts_public_read on public.event_discount_codes for select to anon,authenticated using(active=true and exists(select 1 from public.events e where e.id=event_id and e.status='published' and e.visibility='public'));
create policy event_discounts_owner_manage on public.event_discount_codes for all to authenticated using(exists(select 1 from public.events e where e.id=event_id and e.organiser_id=(select auth.jwt()->>'sub'))) with check(exists(select 1 from public.events e where e.id=event_id and e.organiser_id=(select auth.jwt()->>'sub')));
create policy event_transfers_participant_read on public.event_ticket_transfers for select to authenticated using(from_user_id=(select auth.jwt()->>'sub') or to_user_id=(select auth.jwt()->>'sub'));
create policy event_refunds_participant_read on public.event_refund_requests for select to authenticated using(requester_user_id=(select auth.jwt()->>'sub') or exists(select 1 from public.event_tickets t join public.events e on e.id=t.event_id where t.id=ticket_id and e.organiser_id=(select auth.jwt()->>'sub')));
-- Ticket writes and scan/check-in mutations are intentionally reserved for trusted Edge Functions.
