-- Paid club membership checkout: zero platform commission; club bears Paystack processing fees.
create table if not exists public.club_payout_accounts (
 id uuid primary key default gen_random_uuid(),
 club_id uuid not null unique references public.clubs(id) on delete cascade,
 business_name text not null,
 paystack_subaccount_code text not null unique,
 bank_name text,
 account_last4 text not null check(char_length(account_last4)=4),
 status text not null default 'active' check(status in ('active','disabled')),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
alter table public.club_payout_accounts enable row level security;
revoke all on public.club_payout_accounts from anon,authenticated;

alter table public.club_members add column if not exists expires_at timestamptz;

create table if not exists public.club_membership_orders (
 id uuid primary key default gen_random_uuid(),
 reference text not null unique,
 club_id uuid not null references public.clubs(id) on delete cascade,
 user_id text not null,
 buyer_email text not null,
 amount_subunits bigint not null check(amount_subunits>0),
 currency text not null default 'KES' check(currency='KES'),
 membership_period text not null default 'one_time' check(membership_period in ('one_time','semester','academic_year')),
 status text not null default 'pending' check(status in ('pending','paid','failed','expired')),
 authorization_url text,
 expires_at timestamptz not null default (now()+interval '30 minutes'),
 paystack_transaction_id bigint,
 paystack_fee_subunits bigint not null default 0 check(paystack_fee_subunits>=0),
 paid_at timestamptz,
 created_at timestamptz not null default now(),
 unique(club_id,user_id)
);
create index if not exists club_membership_orders_user_idx on public.club_membership_orders(user_id,created_at desc);
alter table public.club_membership_orders enable row level security;
revoke all on public.club_membership_orders from anon,authenticated;

create or replace function public.create_club_membership_order(
 p_reference text,p_club_id uuid,p_user_id text,p_buyer_email text
) returns public.club_membership_orders
language plpgsql security definer set search_path=public
as $$
declare v_club public.clubs; v_member public.club_members; v_order public.club_membership_orders; v_amount bigint;
begin
 select * into v_club from public.clubs where id=p_club_id and is_public=true for update;
 if not found or v_club.membership_fee_kes<=0 then raise exception 'Club is not accepting paid memberships'; end if;
 v_amount:=round(v_club.membership_fee_kes*100)::bigint;
 select * into v_member from public.club_members where club_id=p_club_id and user_id=p_user_id for update;
 if found and v_member.membership_status='active' and (v_member.expires_at is null or v_member.expires_at>now()) then raise exception 'You are already an active member of this club'; end if;
 select * into v_order from public.club_membership_orders where club_id=p_club_id and user_id=p_user_id for update;
 if found then
  if v_order.status='paid' and v_member.membership_status='active' and (v_member.expires_at is null or v_member.expires_at>now()) then return v_order; end if;
  if v_order.status='pending' and v_order.expires_at>now() then return v_order; end if;
  update public.club_membership_orders set reference=p_reference,buyer_email=p_buyer_email,amount_subunits=v_amount,membership_period=v_club.membership_fee_period,status='pending',authorization_url=null,expires_at=now()+interval '30 minutes',paystack_transaction_id=null,paystack_fee_subunits=0,paid_at=null where id=v_order.id returning * into v_order;
 else
  insert into public.club_membership_orders(reference,club_id,user_id,buyer_email,amount_subunits,membership_period)
  values(p_reference,p_club_id,p_user_id,p_buyer_email,v_amount,v_club.membership_fee_period) returning * into v_order;
 end if;
 if found and v_member.id is not null then
  update public.club_members set membership_status='pending_payment' where id=v_member.id;
 else
  insert into public.club_members(club_id,user_id,membership_status,show_in_public_directory)
  values(p_club_id,p_user_id,'pending_payment',false)
  on conflict(club_id,user_id) do update set membership_status='pending_payment';
 end if;
 return v_order;
end $$;
revoke all on function public.create_club_membership_order(text,uuid,text,text) from public,anon,authenticated;
grant execute on function public.create_club_membership_order(text,uuid,text,text) to service_role;

create or replace function public.complete_club_membership_order(
 p_reference text,p_transaction_id bigint,p_paystack_fee_subunits bigint default 0
) returns jsonb language plpgsql security definer set search_path=public
as $$
declare v_order public.club_membership_orders; v_member public.club_members; v_expiry timestamptz;
begin
 select * into v_order from public.club_membership_orders where reference=p_reference for update;
 if not found then raise exception 'Club membership order not found'; end if;
 if v_order.status='paid' then return jsonb_build_object('success',true,'already_completed',true,'club_id',v_order.club_id); end if;
 if v_order.status<>'pending' or v_order.expires_at<now() then raise exception 'Membership order is no longer payable'; end if;
 select * into v_member from public.club_members where club_id=v_order.club_id and user_id=v_order.user_id for update;
 v_expiry:=case v_order.membership_period when 'semester' then greatest(now(),coalesce(v_member.expires_at,now()))+interval '6 months' when 'academic_year' then greatest(now(),coalesce(v_member.expires_at,now()))+interval '1 year' else null end;
 update public.club_membership_orders set status='paid',paystack_transaction_id=p_transaction_id,paystack_fee_subunits=greatest(0,p_paystack_fee_subunits),paid_at=now() where id=v_order.id;
 insert into public.club_members(club_id,user_id,membership_status,show_in_public_directory,joined_at,expires_at)
 values(v_order.club_id,v_order.user_id,'active',false,now(),v_expiry)
 on conflict(club_id,user_id) do update set membership_status='active',joined_at=case when public.club_members.membership_status='active' then public.club_members.joined_at else now() end,expires_at=excluded.expires_at;
 return jsonb_build_object('success',true,'already_completed',false,'club_id',v_order.club_id);
end $$;
revoke all on function public.complete_club_membership_order(text,bigint,bigint) from public,anon,authenticated;
grant execute on function public.complete_club_membership_order(text,bigint,bigint) to service_role;
