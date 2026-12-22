-- Voucher and booklet system, foundation. Spec: docs/superpowers/specs/2026-12-22-vouchers-design.md
--
-- Additive only: new types, tables and functions; nothing existing is touched. All money
-- here is integer pence (orders stays in numeric pounds). Every write goes through server
-- routes using the service-role client. Customers can only read their own vouchers.

create type public.voucher_offer_type as enum (
  'fixed_cart', 'percent_cart', 'deal_fixed', 'deal_percent', 'free_item', 'free_delivery'
);
create type public.voucher_status as enum ('active', 'paused', 'revoked');
create type public.voucher_redemption_state as enum ('reserved', 'redeemed', 'released', 'refunded');

-- 1. Offer rules ---------------------------------------------------------------

create table public.voucher_campaigns (
  id                  uuid primary key default gen_random_uuid(),
  name                text not null,
  customer_title      text not null,
  customer_subtitle   text,
  offer_type          public.voucher_offer_type not null,
  discount_pence      integer check (discount_pence > 0),
  discount_percent    numeric(5,2) check (discount_percent > 0 and discount_percent <= 100),
  max_discount_pence  integer check (max_discount_pence > 0),
  min_order_pence     integer not null default 0 check (min_order_pence >= 0),
  applicable_deal_ids uuid[] not null default '{}',
  free_item_id        uuid references public.menu_items(id) on delete restrict,
  -- 'pickup' (not 'collection') to match orders.order_type.
  order_channel       text not null default 'all' check (order_channel in ('all', 'delivery', 'pickup')),
  -- 0 = Sunday .. 6 = Saturday, Europe/London.
  valid_days_of_week  smallint[] not null default '{0,1,2,3,4,5,6}'
    check (cardinality(valid_days_of_week) > 0 and valid_days_of_week <@ '{0,1,2,3,4,5,6}'::smallint[]),
  -- Europe/London. An end before the start means the window runs past midnight.
  valid_time_start    time,
  valid_time_end      time,
  first_order_only    boolean not null default false,
  is_signup_offer     boolean not null default false,
  default_max_uses    integer not null default 1 check (default_max_uses >= 1),
  stackable           boolean not null default false,
  badge_color         text not null default 'brand_red',
  -- Stops new codes being issued. Codes already issued are paused or revoked themselves.
  is_active           boolean not null default true,
  created_at          timestamptz not null default now(),
  constraint voucher_campaigns_time_window_pair
    check ((valid_time_start is null) = (valid_time_end is null)),
  -- An offer that is missing its own benefit must not be saveable.
  constraint voucher_campaigns_offer_complete check (
    case offer_type
      when 'fixed_cart'    then discount_pence is not null
      when 'percent_cart'  then discount_percent is not null
      when 'deal_fixed'    then discount_pence is not null and cardinality(applicable_deal_ids) > 0
      when 'deal_percent'  then discount_percent is not null and cardinality(applicable_deal_ids) > 0
      when 'free_item'     then free_item_id is not null
      when 'free_delivery' then order_channel <> 'pickup'
    end
  )
);

-- One live signup offer at a time; retired ones keep their flag for reporting.
create unique index voucher_campaigns_one_signup_offer
  on public.voucher_campaigns (is_signup_offer) where is_signup_offer and is_active;

-- 2. Booklets ------------------------------------------------------------------

create table public.voucher_booklets (
  id                    uuid primary key default gen_random_uuid(),
  title                 text not null,
  subtitle              text,
  headline_savings_text text,
  theme_key             text not null default 'brand_red',
  footer_terms          text,
  is_active             boolean not null default true,
  created_at            timestamptz not null default now()
);

create table public.voucher_booklet_slots (
  id                uuid primary key default gen_random_uuid(),
  booklet_id        uuid not null references public.voucher_booklets(id) on delete cascade,
  campaign_id       uuid not null references public.voucher_campaigns(id) on delete restrict,
  slot_order        smallint not null check (slot_order between 1 and 4),
  start_offset_days integer not null default 0 check (start_offset_days >= 0),
  duration_days     integer not null check (duration_days >= 1),
  unique (booklet_id, slot_order)
);

-- 3. Issuance runs -------------------------------------------------------------

create table public.voucher_batches (
  id                  uuid primary key default gen_random_uuid(),
  batch_name          text not null,
  issuance_mode       text not null
    check (issuance_mode in ('signup_auto', 'single_customer', 'bulk_segment', 'anonymous_print')),
  booklet_id          uuid references public.voucher_booklets(id) on delete restrict,
  campaign_id         uuid references public.voucher_campaigns(id) on delete restrict,
  total_codes         integer not null default 0 check (total_codes >= 0),
  created_by_admin_id uuid references auth.users(id) on delete set null,
  created_at          timestamptz not null default now(),
  constraint voucher_batches_one_source check (num_nonnulls(booklet_id, campaign_id) = 1)
);

-- 4. Codes ---------------------------------------------------------------------

create table public.vouchers (
  id                   uuid primary key default gen_random_uuid(),
  -- 11 random digits plus a Luhn check digit (lib/vouchers/code.ts).
  code                 char(12) not null unique check (code ~ '^[0-9]{12}$'),
  batch_id             uuid references public.voucher_batches(id) on delete restrict,
  campaign_id          uuid not null references public.voucher_campaigns(id) on delete restrict,
  booklet_group_id     uuid,
  -- Cascade, never set null: an ownerless voucher is claimable by anyone.
  assigned_user_id     uuid references auth.users(id) on delete cascade,
  max_uses             integer not null default 1 check (max_uses >= 1),
  uses_count           integer not null default 0 check (uses_count >= 0),
  reserved_count       integer not null default 0 check (reserved_count >= 0),
  status               public.voucher_status not null default 'active',
  -- Admin override for the phone/address/account checks on first-order offers.
  skip_first_order_check boolean not null default false,
  valid_from           timestamptz not null default now(),
  expires_at           timestamptz not null,
  claimed_at           timestamptz,
  created_at           timestamptz not null default now(),
  constraint vouchers_uses_within_max check (uses_count + reserved_count <= max_uses),
  constraint vouchers_window check (expires_at > valid_from)
);

create index vouchers_user_idx          on public.vouchers (assigned_user_id, status, expires_at);
create index vouchers_batch_idx         on public.vouchers (batch_id);
create index vouchers_campaign_idx      on public.vouchers (campaign_id);
create index vouchers_booklet_group_idx on public.vouchers (booklet_group_id);

-- 5. Redemptions: audit log and checkout hold in one --------------------------

create table public.voucher_redemptions (
  id                   uuid primary key default gen_random_uuid(),
  voucher_id           uuid not null references public.vouchers(id) on delete cascade,
  user_id              uuid references auth.users(id) on delete set null,
  order_id             uuid references public.orders(id) on delete set null,
  payment_intent_id    text,
  state                public.voucher_redemption_state not null default 'reserved',
  discount_pence       integer not null check (discount_pence >= 0),
  order_subtotal_pence integer not null check (order_subtotal_pence >= 0),
  source_channel       text not null default 'manual'
    check (source_channel in ('manual', 'qr_scan', 'dashboard_click')),
  -- Normalised (lib/vouchers/identity.ts), for the first-order abuse checks.
  phone_key            text,
  address_key          text,
  reserved_until       timestamptz not null,
  redeemed_at          timestamptz,
  created_at           timestamptz not null default now()
);

-- One voucher per order.
create unique index voucher_redemptions_one_per_order
  on public.voucher_redemptions (order_id);
create index voucher_redemptions_voucher_idx on public.voucher_redemptions (voucher_id);
create index voucher_redemptions_held_idx    on public.voucher_redemptions (reserved_until) where state = 'reserved';
create index voucher_redemptions_phone_idx   on public.voucher_redemptions (phone_key) where phone_key is not null;
create index voucher_redemptions_address_idx on public.voucher_redemptions (address_key) where address_key is not null;

-- 6. Email log -----------------------------------------------------------------

create table public.voucher_email_logs (
  id                  uuid primary key default gen_random_uuid(),
  batch_id            uuid not null references public.voucher_batches(id) on delete cascade,
  user_id             uuid not null references auth.users(id) on delete cascade,
  recipient_email     text not null,
  booklet_group_id    uuid,
  provider_message_id text,
  status              text not null default 'queued' check (status in ('queued', 'sent', 'bounced', 'failed')),
  sent_at             timestamptz,
  created_at          timestamptz not null default now(),
  -- A retry of the same batch can never email the same customer twice.
  unique (batch_id, user_id)
);

-- 7. Access --------------------------------------------------------------------

alter table public.voucher_campaigns     enable row level security;
alter table public.voucher_booklets      enable row level security;
alter table public.voucher_booklet_slots enable row level security;
alter table public.voucher_batches       enable row level security;
alter table public.vouchers              enable row level security;
alter table public.voucher_redemptions   enable row level security;
alter table public.voucher_email_logs    enable row level security;

revoke all on table
  public.voucher_campaigns, public.voucher_booklets, public.voucher_booklet_slots,
  public.voucher_batches, public.vouchers, public.voucher_redemptions, public.voucher_email_logs
from anon, authenticated;
grant all on table
  public.voucher_campaigns, public.voucher_booklets, public.voucher_booklet_slots,
  public.voucher_batches, public.vouchers, public.voucher_redemptions, public.voucher_email_logs
to service_role;

grant select on table public.vouchers to authenticated;
create policy "vouchers: select own" on public.vouchers
  for select to authenticated using ((select auth.uid()) = assigned_user_id);

-- 8. Redemption functions ------------------------------------------------------
--
-- Rejections carry their own SQLSTATE so the API maps them without matching on text
-- (same approach as redeem_reward):
--
--   VC001  code not found
--   VC002  paused or revoked
--   VC003  not valid yet
--   VC004  expired
--   VC005  belongs to another account
--   VC006  no uses left, or held by another checkout
--   VC007  first-order offer and this customer has ordered or used one before
--   VC008  this order already carries a different voucher
--   VC009  already claimed
--
-- Lock order is always voucher row, then redemption row.

-- Frees holds whose checkout can no longer be paid. reserve_voucher calls it for the code
-- in hand, so capacity is right without a scheduler; call it with no argument to sweep all.
create function public.release_expired_voucher_reservations(p_voucher_id uuid default null)
returns integer language plpgsql set search_path = public, pg_temp as $$
declare
  v_id    uuid;
  v_n     integer;
  v_total integer := 0;
begin
  for v_id in
    select distinct voucher_id from voucher_redemptions
     where state = 'reserved' and reserved_until < now()
       and (p_voucher_id is null or voucher_id = p_voucher_id)
     order by voucher_id
  loop
    perform 1 from vouchers where id = v_id for update;
    update voucher_redemptions set state = 'released'
     where voucher_id = v_id and state = 'reserved' and reserved_until < now();
    get diagnostics v_n = row_count;
    update vouchers set reserved_count = reserved_count - v_n where id = v_id;
    v_total := v_total + v_n;
  end loop;
  return v_total;
end $$;

-- Holds one use for an order that is about to be paid. Offer rules that depend on the
-- basket (minimum spend, channel, day/time, deals) are checked by lib/vouchers/evaluate.ts
-- before this; everything that can race is checked here, under the row lock.
create function public.reserve_voucher(
  p_code text, p_order_id uuid, p_user_id uuid,
  p_discount_pence integer, p_subtotal_pence integer,
  p_hold_until timestamptz,
  p_phone_key text default null, p_address_key text default null,
  p_source text default 'manual'
) returns public.voucher_redemptions
language plpgsql set search_path = public, pg_temp as $$
declare
  v_voucher vouchers%rowtype;
  v_first   boolean;
  v_row     voucher_redemptions%rowtype;
begin
  select * into v_voucher from vouchers where code = p_code for update;
  if not found then raise exception 'Voucher not found' using errcode = 'VC001'; end if;

  -- A retried request for the same order gets the hold it already has.
  select * into v_row from voucher_redemptions where order_id = p_order_id;
  if found then
    if v_row.voucher_id = v_voucher.id and v_row.state = 'reserved' and v_row.reserved_until >= now() then
      return v_row;
    end if;
    raise exception 'This order already has a voucher' using errcode = 'VC008';
  end if;

  if v_voucher.status <> 'active'    then raise exception 'Voucher is not active' using errcode = 'VC002'; end if;
  if v_voucher.valid_from > now()    then raise exception 'Voucher is not valid yet' using errcode = 'VC003'; end if;
  if v_voucher.expires_at <= now()   then raise exception 'Voucher has expired' using errcode = 'VC004'; end if;
  if v_voucher.assigned_user_id is not null and v_voucher.assigned_user_id is distinct from p_user_id then
    raise exception 'Voucher belongs to another account' using errcode = 'VC005';
  end if;

  perform release_expired_voucher_reservations(v_voucher.id);
  select * into v_voucher from vouchers where id = v_voucher.id;
  if v_voucher.uses_count + v_voucher.reserved_count >= v_voucher.max_uses then
    raise exception 'Voucher has no uses left' using errcode = 'VC006';
  end if;

  select first_order_only into v_first from voucher_campaigns where id = v_voucher.campaign_id;
  if v_first and not v_voucher.skip_first_order_check then
    -- Two different codes with one phone number must not both pass, so first-order
    -- reservations take turns. ponytail: one global lock, key it by phone if it ever queues.
    perform pg_advisory_xact_lock(hashtext('voucher_first_order'));

    if p_user_id is not null and exists (
      select 1 from orders
       where user_id = p_user_id and id <> p_order_id and status not in ('pending', 'cancelled', 'failed')
    ) then
      raise exception 'First order only' using errcode = 'VC007';
    end if;

    if p_phone_key is not null and exists (
      select 1 from voucher_redemptions r
        join vouchers v on v.id = r.voucher_id
        join voucher_campaigns c on c.id = v.campaign_id
       where c.first_order_only and r.phone_key = p_phone_key
         and (r.state = 'redeemed' or (r.state = 'reserved' and r.reserved_until >= now()))
    ) then
      raise exception 'First order only' using errcode = 'VC007';
    end if;

    -- Two per household per 90 days: allows a housemate, stops a serial claimer.
    if p_address_key is not null and (
      select count(*) from voucher_redemptions r
        join vouchers v on v.id = r.voucher_id
        join voucher_campaigns c on c.id = v.campaign_id
       where c.first_order_only and r.address_key = p_address_key
         and r.created_at > now() - interval '90 days'
         and (r.state = 'redeemed' or (r.state = 'reserved' and r.reserved_until >= now()))
    ) >= 2 then
      raise exception 'First order only' using errcode = 'VC007';
    end if;
  end if;

  update vouchers set reserved_count = reserved_count + 1 where id = v_voucher.id;
  insert into voucher_redemptions (
    voucher_id, user_id, order_id, discount_pence, order_subtotal_pence,
    source_channel, phone_key, address_key, reserved_until
  ) values (
    v_voucher.id, p_user_id, p_order_id, p_discount_pence, p_subtotal_pence,
    p_source, p_phone_key, p_address_key, p_hold_until
  ) returning * into v_row;
  return v_row;
end $$;

-- Payment succeeded. Safe to repeat (webhook and redirect both call it) and a no-op,
-- returning null, for an order without a voucher.
create function public.commit_voucher(p_order_id uuid, p_payment_intent_id text default null)
returns public.voucher_redemptions
language plpgsql set search_path = public, pg_temp as $$
declare
  v_voucher_id uuid;
  v_row        voucher_redemptions%rowtype;
begin
  select voucher_id into v_voucher_id from voucher_redemptions where order_id = p_order_id;
  if not found then return null; end if;
  perform 1 from vouchers where id = v_voucher_id for update;
  select * into v_row from voucher_redemptions where order_id = p_order_id for update;

  if v_row.state = 'reserved' then
    update vouchers set reserved_count = reserved_count - 1, uses_count = uses_count + 1 where id = v_voucher_id;
  elsif v_row.state = 'released' then
    -- The hold lapsed before this payment was reported. The customer has already paid the
    -- discounted price, so the use is recorded even if that takes the code past its limit.
    update vouchers
       set uses_count = uses_count + 1,
           max_uses   = greatest(max_uses, uses_count + reserved_count + 1)
     where id = v_voucher_id;
  else
    return v_row;
  end if;

  update voucher_redemptions
     set state = 'redeemed', redeemed_at = now(),
         payment_intent_id = coalesce(p_payment_intent_id, payment_intent_id)
   where id = v_row.id returning * into v_row;
  return v_row;
end $$;

-- Payment failed or the checkout expired. Only ever undoes a hold, so a late failure
-- event cannot reverse a payment that went through.
create function public.release_voucher(p_order_id uuid)
returns public.voucher_redemptions
language plpgsql set search_path = public, pg_temp as $$
declare
  v_voucher_id uuid;
  v_row        voucher_redemptions%rowtype;
begin
  select voucher_id into v_voucher_id from voucher_redemptions where order_id = p_order_id;
  if not found then return null; end if;
  perform 1 from vouchers where id = v_voucher_id for update;
  update voucher_redemptions set state = 'released'
   where order_id = p_order_id and state = 'reserved' returning * into v_row;
  if not found then return null; end if;
  update vouchers set reserved_count = reserved_count - 1 where id = v_voucher_id;
  return v_row;
end $$;

-- The shop cancelled a paid order and staff chose to give the voucher back.
create function public.reinstate_voucher(p_order_id uuid)
returns public.voucher_redemptions
language plpgsql set search_path = public, pg_temp as $$
declare
  v_voucher_id uuid;
  v_row        voucher_redemptions%rowtype;
begin
  select voucher_id into v_voucher_id from voucher_redemptions where order_id = p_order_id;
  if not found then return null; end if;
  perform 1 from vouchers where id = v_voucher_id for update;
  update voucher_redemptions set state = 'refunded'
   where order_id = p_order_id and state = 'redeemed' returning * into v_row;
  if not found then return null; end if;
  update vouchers set uses_count = uses_count - 1 where id = v_voucher_id;
  return v_row;
end $$;

-- Binds an unassigned paper code to a customer's wallet. Repeating it is harmless.
create function public.claim_voucher(p_code text, p_user_id uuid)
returns public.vouchers
language plpgsql set search_path = public, pg_temp as $$
declare
  v_voucher vouchers%rowtype;
begin
  select * into v_voucher from vouchers where code = p_code for update;
  if not found then raise exception 'Voucher not found' using errcode = 'VC001'; end if;
  if v_voucher.assigned_user_id = p_user_id then return v_voucher; end if;
  if v_voucher.assigned_user_id is not null then raise exception 'Voucher already claimed' using errcode = 'VC009'; end if;
  if v_voucher.status <> 'active'  then raise exception 'Voucher is not active' using errcode = 'VC002'; end if;
  if v_voucher.expires_at <= now() then raise exception 'Voucher has expired' using errcode = 'VC004'; end if;
  if v_voucher.uses_count + v_voucher.reserved_count >= v_voucher.max_uses then
    raise exception 'Voucher has no uses left' using errcode = 'VC006';
  end if;
  update vouchers set assigned_user_id = p_user_id, claimed_at = now()
   where id = v_voucher.id returning * into v_voucher;
  return v_voucher;
end $$;

-- Default privileges on this project grant new functions to the API roles, so take them back.
revoke execute on function
  public.release_expired_voucher_reservations(uuid),
  public.reserve_voucher(text, uuid, uuid, integer, integer, timestamptz, text, text, text),
  public.commit_voucher(uuid, text), public.release_voucher(uuid),
  public.reinstate_voucher(uuid), public.claim_voucher(text, uuid)
from public, anon, authenticated;
grant execute on function
  public.release_expired_voucher_reservations(uuid),
  public.reserve_voucher(text, uuid, uuid, integer, integer, timestamptz, text, text, text),
  public.commit_voucher(uuid, text), public.release_voucher(uuid),
  public.reinstate_voucher(uuid), public.claim_voucher(text, uuid)
to service_role;
