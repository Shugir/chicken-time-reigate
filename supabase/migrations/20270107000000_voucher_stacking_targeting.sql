-- Several vouchers on one order, and offers aimed at chosen deals and menu items.
--
-- Adds two columns and one function, and replaces reserve_voucher, commit_voucher,
-- release_voucher, reinstate_voucher and voucher_analytics with the same signatures.
--
-- Deploy the code soon after applying this: until then the old code reads `stackable` with
-- its old meaning and lets vouchers combine with promo codes and rewards.
--
--   VC008  this voucher, or one already on the order, cannot be combined with others
--   VC010  the order already has the most vouchers it can take

-- 1. Campaign rules ----------------------------------------------------------------

-- `stackable` used to mean "works with promo codes and rewards". That rule moves to its own
-- column with every campaign's present setting, and `stackable` now means "works with other
-- vouchers", which is on unless staff switch it off.
alter table public.voucher_campaigns
  add column combines_with_codes boolean not null default false,
  -- With applicable_deal_ids, what the offer is for. Both empty means the whole order.
  add column applicable_item_ids uuid[] not null default '{}';
update public.voucher_campaigns set combines_with_codes = stackable;
alter table public.voucher_campaigns alter column stackable set default true;
update public.voucher_campaigns set stackable = true where not stackable;

-- "Off a deal" offers can now name menu items as well as deals, but must still name something.
-- A free item keeps its first choice in free_item_id, which stops that item being deleted.
alter table public.voucher_campaigns
  drop constraint voucher_campaigns_offer_complete,
  add constraint voucher_campaigns_offer_complete check (
    case offer_type
      when 'fixed_cart'    then discount_pence is not null
      when 'percent_cart'  then discount_percent is not null
      when 'deal_fixed'    then discount_pence is not null and cardinality(applicable_deal_ids) + cardinality(applicable_item_ids) > 0
      when 'deal_percent'  then discount_percent is not null and cardinality(applicable_deal_ids) + cardinality(applicable_item_ids) > 0
      when 'free_item'     then free_item_id is not null
      when 'free_delivery' then order_channel <> 'pickup'
    end
  );

-- 2. Several vouchers per order ------------------------------------------------------

drop index public.voucher_redemptions_one_per_order;
create unique index voucher_redemptions_once_per_order
  on public.voucher_redemptions (order_id, voucher_id);

-- As in 20261227000000, except that an order can take up to three vouchers when all of them
-- are stackable. Every refusal names its code in `detail`. Lock order: the order, then the
-- voucher, then its redemptions.
create or replace function public.reserve_voucher(
  p_code text, p_order_id uuid, p_user_id uuid,
  p_discount_pence integer, p_subtotal_pence integer,
  p_hold_until timestamptz,
  p_phone_key text default null, p_address_key text default null,
  p_source text default 'manual'
) returns public.voucher_redemptions
language plpgsql set search_path = public, pg_temp as $$
declare
  -- The same number as MAX_VOUCHERS_PER_ORDER in lib/vouchers/session.ts.
  c_max_per_order constant integer := 3;
  v_voucher   vouchers%rowtype;
  v_first     boolean;
  v_stackable boolean;
  v_row       voucher_redemptions%rowtype;
begin
  -- Two requests for one order take turns, so they cannot both pass the checks below.
  perform 1 from orders where id = p_order_id for update;
  select * into v_voucher from vouchers where code = p_code for update;
  if not found then raise exception 'Voucher not found' using errcode = 'VC001', detail = p_code; end if;
  select first_order_only, stackable into v_first, v_stackable from voucher_campaigns where id = v_voucher.campaign_id;

  -- A retried request for the same order gets the hold it already has.
  select * into v_row from voucher_redemptions where order_id = p_order_id and voucher_id = v_voucher.id;
  if found then
    if v_row.state = 'reserved' and v_row.reserved_until >= now() then return v_row; end if;
    raise exception 'This order already used this voucher' using errcode = 'VC008', detail = p_code;
  end if;
  if (select count(*) from voucher_redemptions where order_id = p_order_id) >= c_max_per_order then
    raise exception 'This order has the most vouchers it can take' using errcode = 'VC010', detail = p_code;
  end if;
  if exists (
    select 1 from voucher_redemptions r
      join vouchers v on v.id = r.voucher_id
      join voucher_campaigns c on c.id = v.campaign_id
     where r.order_id = p_order_id and not (c.stackable and v_stackable)
  ) then
    raise exception 'Vouchers cannot be combined' using errcode = 'VC008', detail = p_code;
  end if;

  if v_voucher.status <> 'active'    then raise exception 'Voucher is not active' using errcode = 'VC002', detail = p_code; end if;
  if v_voucher.valid_from > now()    then raise exception 'Voucher is not valid yet' using errcode = 'VC003', detail = p_code; end if;
  if v_voucher.expires_at <= now()   then raise exception 'Voucher has expired' using errcode = 'VC004', detail = p_code; end if;
  if v_voucher.assigned_user_id is not null and v_voucher.assigned_user_id is distinct from p_user_id then
    raise exception 'Voucher belongs to another account' using errcode = 'VC005', detail = p_code;
  end if;

  perform release_expired_voucher_reservations(v_voucher.id);
  select * into v_voucher from vouchers where id = v_voucher.id;
  if v_voucher.uses_count + v_voucher.reserved_count >= v_voucher.max_uses then
    raise exception 'Voucher has no uses left' using errcode = 'VC006', detail = p_code;
  end if;

  if v_first and not v_voucher.skip_first_order_check then
    -- Two different codes with one phone number must not both pass, on one order or on two, so
    -- first-order reservations take turns. ponytail: one global lock, key it by phone if it ever queues.
    perform pg_advisory_xact_lock(hashtext('voucher_first_order'));

    if p_user_id is not null and exists (
      select 1 from orders
       where user_id = p_user_id and id <> p_order_id and status not in ('pending', 'cancelled', 'failed')
    ) then
      raise exception 'First order only' using errcode = 'VC007', detail = p_code;
    end if;

    if p_phone_key is not null and exists (
      select 1 from voucher_redemptions r
        join vouchers v on v.id = r.voucher_id
        join voucher_campaigns c on c.id = v.campaign_id
       where c.first_order_only and r.phone_key = p_phone_key
         and (r.state = 'redeemed' or (r.state = 'reserved' and r.reserved_until >= now()))
    ) then
      raise exception 'First order only' using errcode = 'VC007', detail = p_code;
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
      raise exception 'First order only' using errcode = 'VC007', detail = p_code;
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

-- Holds every voucher of an order, or none of them. p_vouchers is [{code, discount_pence, source}].
create function public.reserve_vouchers(
  p_order_id uuid, p_vouchers jsonb, p_user_id uuid, p_subtotal_pence integer, p_hold_until timestamptz,
  p_phone_key text default null, p_address_key text default null
) returns integer
language plpgsql set search_path = public, pg_temp as $$
declare
  v_item  jsonb;
  v_total integer := 0;
begin
  perform 1 from orders where id = p_order_id for update;
  -- All of them, in id order and before any other lock, so two checkouts that share
  -- vouchers wait for each other instead of deadlocking.
  perform 1 from vouchers
    where code in (select (i->>'code')::bpchar from jsonb_array_elements(p_vouchers) i) order by id for update;
  for v_item in select i from jsonb_array_elements(p_vouchers) with ordinality x(i, n) order by n loop
    perform reserve_voucher(
      v_item->>'code', p_order_id, p_user_id, (v_item->>'discount_pence')::int, p_subtotal_pence,
      p_hold_until, p_phone_key, p_address_key, coalesce(v_item->>'source', 'manual'));
    v_total := v_total + 1;
  end loop;
  return v_total;
end $$;

-- Payment succeeded: spends every voucher on the order. Safe to repeat (webhook and redirect
-- both call it). Returns one of the redemptions, or null for an order without a voucher.
create or replace function public.commit_voucher(p_order_id uuid, p_payment_intent_id text default null)
returns public.voucher_redemptions
language plpgsql set search_path = public, pg_temp as $$
declare
  v_voucher_id uuid;
  v_row        voucher_redemptions%rowtype;
  v_result     voucher_redemptions%rowtype;
begin
  for v_voucher_id in select voucher_id from voucher_redemptions where order_id = p_order_id order by voucher_id loop
    perform 1 from vouchers where id = v_voucher_id for update;
    select * into v_row from voucher_redemptions where order_id = p_order_id and voucher_id = v_voucher_id for update;

    if v_row.state in ('reserved', 'released') then
      if v_row.state = 'reserved' then
        update vouchers set reserved_count = reserved_count - 1, uses_count = uses_count + 1 where id = v_voucher_id;
      else
        -- The hold lapsed before this payment was reported. The customer has already paid the
        -- discounted price, so the use is recorded even if that takes the code past its limit.
        update vouchers
           set uses_count = uses_count + 1,
               max_uses   = greatest(max_uses, uses_count + reserved_count + 1)
         where id = v_voucher_id;
      end if;
      update voucher_redemptions
         set state = 'redeemed', redeemed_at = now(),
             payment_intent_id = coalesce(p_payment_intent_id, payment_intent_id)
       where id = v_row.id returning * into v_row;
    end if;
    v_result := v_row;
  end loop;
  if v_result.id is null then return null; end if;
  return v_result;
end $$;

-- Payment failed or the checkout expired: frees every hold on the order. Only ever undoes a
-- hold, so a late failure event cannot reverse a payment that went through.
create or replace function public.release_voucher(p_order_id uuid)
returns public.voucher_redemptions
language plpgsql set search_path = public, pg_temp as $$
declare
  v_voucher_id uuid;
  v_row        voucher_redemptions%rowtype;
  v_result     voucher_redemptions%rowtype;
begin
  for v_voucher_id in select voucher_id from voucher_redemptions where order_id = p_order_id order by voucher_id loop
    perform 1 from vouchers where id = v_voucher_id for update;
    update voucher_redemptions set state = 'released'
     where order_id = p_order_id and voucher_id = v_voucher_id and state = 'reserved' returning * into v_row;
    if found then
      update vouchers set reserved_count = reserved_count - 1 where id = v_voucher_id;
      v_result := v_row;
    end if;
  end loop;
  if v_result.id is null then return null; end if;
  return v_result;
end $$;

-- The shop cancelled or fully refunded the order: gives every voucher on it back, including
-- one whose payment report has not arrived yet, so a late commit cannot spend it.
create or replace function public.reinstate_voucher(p_order_id uuid)
returns public.voucher_redemptions
language plpgsql set search_path = public, pg_temp as $$
declare
  v_voucher_id uuid;
  v_before     voucher_redemption_state;
  v_row        voucher_redemptions%rowtype;
  v_result     voucher_redemptions%rowtype;
begin
  for v_voucher_id in select voucher_id from voucher_redemptions where order_id = p_order_id order by voucher_id loop
    perform 1 from vouchers where id = v_voucher_id for update;
    select state into v_before from voucher_redemptions where order_id = p_order_id and voucher_id = v_voucher_id for update;
    continue when v_before = 'refunded';

    update voucher_redemptions set state = 'refunded'
     where order_id = p_order_id and voucher_id = v_voucher_id returning * into v_row;
    update vouchers
       set uses_count     = uses_count     - (v_before = 'redeemed')::int,
           reserved_count = reserved_count - (v_before = 'reserved')::int
     where id = v_voucher_id;
    v_result := v_row;
  end loop;
  if v_result.id is null then return null; end if;
  return v_result;
end $$;

-- 3. Analytics -------------------------------------------------------------------------

-- As in 20270102000000, except that the value of an order with several vouchers is shared
-- between them, so no order or pound is counted twice, and the list of top offers leaves out
-- archived ones. Totals still include them: they did cost and earn that money.
create or replace function public.voucher_analytics(p_from timestamptz default null) returns jsonb
language sql stable set search_path = public, pg_temp as $$
  with paid as (
    select o.id, round(greatest(o.total_amount - o.refunded_amount, 0) * 100)::bigint as net, r.voucher_id, r.discount_pence,
           count(*) over (partition by o.id) as vouchers, row_number() over (partition by o.id order by r.voucher_id) as nth
      from orders o
      left join voucher_redemptions r on r.order_id = o.id and r.state = 'redeemed'
     where (p_from is null or o.created_at >= p_from)
       and (o.status not in ('pending', 'pending_approval', 'cancelled')
            or (o.status = 'cancelled' and o.stripe_payment_intent_id is not null
                and (o.accepted_at is not null or o.refunded_amount > 0)))
  ),
  sales as (
    -- The odd penny goes to the first voucher.
    select voucher_id, discount_pence, nth, net / vouchers + case when nth = 1 then net % vouchers else 0 end as net from paid
  ),
  facts as (
    select v.id as voucher_id, 1 as issued,
           (v.id in (select s.voucher_id from sales s where s.voucher_id is not null))::int as used,
           0 as redeemed, 0::bigint as discount, 0::bigint as revenue
      from vouchers v where p_from is null or v.created_at >= p_from
    union all
    select voucher_id, 0, 0, 1, discount_pence, net from sales where voucher_id is not null
  ),
  sourced as (
    select f.*, k.id is not null as is_booklet, coalesce(k.id, c.id) as source_id, coalesce(k.title, c.name) as name,
           case when k.id is not null then k.deleted_at else c.deleted_at end as source_deleted_at,
           case when b.issuance_mode = 'signup_auto'     then 'signup'
                when b.issuance_mode = 'anonymous_print' then 'print'
                when k.id is not null                    then 'booklet'
                else 'direct' end as channel
      from facts f
      join vouchers v on v.id = f.voucher_id
      join voucher_campaigns c on c.id = v.campaign_id
      left join voucher_batches  b on b.id = v.batch_id
      left join voucher_booklets k on k.id = b.booklet_id
  )
  select jsonb_build_object(
    'channels', (
      select coalesce(jsonb_agg(to_jsonb(x)), '[]') from (
        select channel, sum(issued) as issued, sum(used) as used, sum(redeemed) as redeemed,
               sum(discount) as discount_pence, sum(revenue) as revenue_pence
          from sourced group by channel) x),
    'top', (
      select coalesce(jsonb_agg(to_jsonb(x)), '[]') from (
        select source_id as id, is_booklet, name, sum(issued) as issued, sum(used) as used, sum(redeemed) as redeemed,
               sum(discount) as discount_pence, sum(revenue) as revenue_pence
          from sourced where source_deleted_at is null group by source_id, is_booklet, name
         order by sum(revenue) desc, sum(redeemed) desc, sum(issued) desc, name limit 10) x),
    'orders', (
      select jsonb_build_object(
        'voucher', jsonb_build_object('orders', count(*) filter (where nth = 1 and voucher_id is not null), 'revenue_pence', coalesce(sum(net) filter (where voucher_id is not null), 0)),
        'regular', jsonb_build_object('orders', count(*) filter (where voucher_id is null), 'revenue_pence', coalesce(sum(net) filter (where voucher_id is null), 0)))
        from sales)
  )
$$;

-- 4. Access ------------------------------------------------------------------------------

revoke execute on function public.reserve_vouchers(uuid, jsonb, uuid, integer, timestamptz, text, text) from public, anon, authenticated;
grant execute on function public.reserve_vouchers(uuid, jsonb, uuid, integer, timestamptz, text, text) to service_role;
