-- Booklets, print sheets and voucher analytics (vouchers Phase 5). Additive, apart from three
-- replaced functions. Everything here is service-role only; the admin API routes and the print
-- page check the member of staff first.
--
--   VA006  the booklet is missing or inactive
--   VA007  a booklet needs 2 to 4 vouchers

-- 1. Slots -----------------------------------------------------------------------

alter table public.voucher_booklet_slots
  add column label text check (char_length(label) between 1 and 20);

-- What the slot said when the code was issued. A booklet can be edited afterwards, and codes
-- already printed or emailed must keep the place and wording they went out with.
alter table public.vouchers
  add column slot_order smallint check (slot_order between 1 and 4),
  add column slot_label text;

-- Saves a booklet and its slots together. p_id null makes a new one; an unknown id returns
-- null. p_slots is [{campaign_id, label, start_offset_days, duration_days}] in order.
create function public.save_voucher_booklet(p_id uuid, p_booklet jsonb, p_slots jsonb) returns uuid
language plpgsql set search_path = public, pg_temp as $$
declare v_id uuid;
begin
  if jsonb_array_length(p_slots) not between 2 and 4 then
    raise exception 'A booklet needs 2 to 4 vouchers' using errcode = 'VA007';
  end if;

  if p_id is null then
    insert into voucher_booklets (title, subtitle, headline_savings_text, theme_key, footer_terms, is_active)
    values (p_booklet->>'title', p_booklet->>'subtitle', p_booklet->>'headline_savings_text', p_booklet->>'theme_key',
            p_booklet->>'footer_terms', (p_booklet->>'is_active')::boolean)
    returning id into v_id;
  else
    update voucher_booklets set
      title = p_booklet->>'title', subtitle = p_booklet->>'subtitle',
      headline_savings_text = p_booklet->>'headline_savings_text', theme_key = p_booklet->>'theme_key',
      footer_terms = p_booklet->>'footer_terms', is_active = (p_booklet->>'is_active')::boolean
     where id = p_id returning id into v_id;
    if v_id is null then return null; end if;
    delete from voucher_booklet_slots where booklet_id = v_id;
  end if;

  insert into voucher_booklet_slots (booklet_id, campaign_id, slot_order, label, start_offset_days, duration_days)
  select v_id, (s.slot->>'campaign_id')::uuid, s.n, s.slot->>'label',
         (s.slot->>'start_offset_days')::int, (s.slot->>'duration_days')::int
    from jsonb_array_elements(p_slots) with ordinality s(slot, n);
  return v_id;
end $$;

-- 2. Issuing ---------------------------------------------------------------------

-- As in 20261230000000, except that a booklet must be active, and each code keeps its slot.
-- p_offers entries may now also carry slot_label.
create or replace function public.issue_voucher_batch(
  p_id uuid, p_name text, p_mode text, p_admin_id uuid,
  p_campaign_id uuid, p_booklet_id uuid, p_offers jsonb, p_codes text[],
  p_max_uses integer default null, p_user_id uuid default null,
  p_segment text default null, p_quantity integer default null, p_email boolean default false
) returns public.voucher_batches
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_batch  voucher_batches%rowtype;
  v_users  uuid[];
  v_emails text[];
  v_groups uuid[];
  v_people integer;
  v_offers integer := jsonb_array_length(p_offers);
begin
  select * into v_batch from voucher_batches where id = p_id;
  if found then return v_batch; end if;

  if p_booklet_id is not null then
    perform 1 from voucher_booklets where id = p_booklet_id and is_active for share;
    if not found then raise exception 'Booklet is missing or inactive' using errcode = 'VA006'; end if;
  end if;

  -- Locked, so an offer cannot be switched off half way through.
  perform 1 from voucher_campaigns c
    where c.is_active and c.id in (select (o->>'campaign_id')::uuid from jsonb_array_elements(p_offers) o)
    for share;
  if v_offers = 0 or exists (
    select 1 from jsonb_array_elements(p_offers) o
     where not exists (select 1 from voucher_campaigns c where c.id = (o->>'campaign_id')::uuid and c.is_active)
  ) then
    raise exception 'Campaign is missing or inactive' using errcode = 'VA004';
  end if;

  case p_mode
    when 'single_customer' then
      select array_agg(id), array_agg(email::text) into v_users, v_emails from auth.users where id = p_user_id;
    when 'bulk_segment' then
      select array_agg(s.user_id), array_agg(s.email) into v_users, v_emails from voucher_segment_customers(p_segment) s;
    when 'anonymous_print' then
      v_users  := array_fill(null::uuid, array[p_quantity]);
      v_emails := array_fill(null::text, array[p_quantity]);
  end case;
  v_people := coalesce(cardinality(v_users), 0);
  if v_people = 0 then raise exception 'Nobody to issue to' using errcode = 'VA002'; end if;
  if v_people * v_offers > cardinality(p_codes) then
    raise exception 'Not enough codes' using errcode = 'VA001';
  end if;
  if v_offers > 1 then
    select array_agg(gen_random_uuid()) into v_groups from generate_series(1, v_people);
  end if;

  insert into voucher_batches (id, batch_name, issuance_mode, campaign_id, booklet_id, total_codes, created_by_admin_id)
  values (p_id, p_name, p_mode, p_campaign_id, p_booklet_id, v_people * v_offers, p_admin_id)
  returning * into v_batch;

  insert into vouchers (code, batch_id, campaign_id, booklet_group_id, slot_order, slot_label, assigned_user_id, max_uses, valid_from, expires_at)
  select p_codes[(p.n - 1) * v_offers + o.n], p_id, c.id, v_groups[p.n],
         case when p_booklet_id is not null then o.n end, o.offer->>'slot_label', p.user_id,
         coalesce(p_max_uses, c.default_max_uses),
         (o.offer->>'valid_from')::timestamptz, (o.offer->>'expires_at')::timestamptz
    from unnest(v_users) with ordinality p(user_id, n)
   cross join jsonb_array_elements(p_offers) with ordinality o(offer, n)
    join voucher_campaigns c on c.id = (o.offer->>'campaign_id')::uuid;

  if p_email then
    insert into voucher_email_logs (batch_id, user_id, recipient_email, booklet_group_id)
    select p_id, v_users[n], v_emails[n], v_groups[n]
      from generate_series(1, v_people) n
     where v_users[n] is not null and v_emails[n] <> '' and marketing_email_allowed(v_users[n]);
    -- A print batch has nobody to email. Anyone else must include somebody who agreed to it.
    if not found and p_mode <> 'anonymous_print' then
      raise exception 'Nobody has opted in to email' using errcode = 'VA005';
    end if;
  end if;
  return v_batch;
end $$;

-- As in 20261229000000, plus booklet_id. Dropped first because its columns change.
drop function public.voucher_batch_summaries(uuid);
create function public.voucher_batch_summaries(p_batch_id uuid default null)
returns table (
  id uuid, batch_name text, issuance_mode text, booklet_id uuid, offer_name text, created_at timestamptz,
  issued bigint, redeemed bigint, revoked bigint,
  emails_sent bigint, emails_unsent bigint, emails_failed bigint, emails_unconfirmed bigint
)
language sql stable set search_path = public, pg_temp as $$
  select b.id, b.batch_name, b.issuance_mode, b.booklet_id, coalesce(c.name, k.title), b.created_at,
         v.issued, v.redeemed, v.revoked, e.sent, e.unsent, e.failed, e.unconfirmed
    from voucher_batches b
    left join voucher_campaigns c on c.id = b.campaign_id
    left join voucher_booklets  k on k.id = b.booklet_id
   cross join lateral (
     select count(*) as issued, coalesce(sum(uses_count), 0) as redeemed,
            count(*) filter (where status = 'revoked') as revoked
       from vouchers where batch_id = b.id) v
   cross join lateral (
     select count(*) filter (where status = 'sent')    as sent,
            count(*) filter (where status = 'queued')  as unsent,
            count(*) filter (where status in ('failed', 'bounced')) as failed,
            count(*) filter (where status = 'sending') as unconfirmed
       from voucher_email_logs where batch_id = b.id) e
   where p_batch_id is null or b.id = p_batch_id
   order by b.created_at desc
   limit 200
$$;

-- As in 20261229000000, except that the codes of one booklet stay together, in slot order.
create or replace function public.voucher_batch_export(p_batch_id uuid) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'code', v.code, 'offer', c.name, 'title', c.customer_title, 'status', v.status,
           'uses', v.uses_count, 'max_uses', v.max_uses, 'valid_from', v.valid_from, 'expires_at', v.expires_at,
           'customer_name', p.full_name, 'customer_email', u.email
         ) order by v.created_at, v.booklet_group_id, v.slot_order, v.code), '[]')
    from vouchers v
    join voucher_campaigns c on c.id = v.campaign_id
    left join auth.users u on u.id = v.assigned_user_id
    left join profiles p on p.id = v.assigned_user_id
   where v.batch_id = p_batch_id
$$;

-- 3. Print sheets ------------------------------------------------------------------

-- Everything the print page needs, as one JSON value; null for an unknown batch. Only codes
-- that would still work for whoever is handed the paper: a used, expired, paused, revoked or
-- already claimed one is left out, and `left_out` says how many were.
create function public.voucher_batch_print(p_batch_id uuid) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  with codes as (
    select v.*, v.status = 'active' and v.expires_at > now() and v.uses_count + v.reserved_count < v.max_uses
                and v.claimed_at is null as printable
      from vouchers v where v.batch_id = p_batch_id
  )
  select jsonb_build_object(
    'batch_name', b.batch_name, 'issuance_mode', b.issuance_mode,
    'booklet', case when k.id is not null then to_jsonb(k) end,
    'left_out', (select count(*) from codes where not printable),
    'vouchers', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'code', v.code, 'group_id', v.booklet_group_id, 'slot_label', v.slot_label,
               'valid_from', v.valid_from, 'expires_at', v.expires_at,
               'customer_name', p.full_name, 'campaign', to_jsonb(c)
             ) order by v.booklet_group_id, v.slot_order, v.code), '[]')
        from codes v
        join voucher_campaigns c on c.id = v.campaign_id
        left join profiles p on p.id = v.assigned_user_id
       where v.printable)
  )
    from voucher_batches b left join voucher_booklets k on k.id = b.booklet_id
   where b.id = p_batch_id
$$;

-- 4. Analytics ---------------------------------------------------------------------

-- What vouchers cost and brought in since p_from (null: ever). Money is integer pence, and
-- order values are after refunds.
--
-- An order counts by the day it was placed and under the same rule as the sales reports
-- (isPaidSale in lib/admin/pipeline.ts): the card was charged. So a voucher on an order the
-- shop has not accepted yet, or turned down, counts for nothing here.
--
-- `used` is how many of the codes issued in the period have been redeemed; `redeemed` is every
-- redemption in the period, whenever its code was issued.
create function public.voucher_analytics(p_from timestamptz default null) returns jsonb
language sql stable set search_path = public, pg_temp as $$
  with sales as (
    select round(greatest(o.total_amount - o.refunded_amount, 0) * 100)::bigint as net, r.voucher_id, r.discount_pence
      from orders o
      left join voucher_redemptions r on r.order_id = o.id and r.state = 'redeemed'
     where (p_from is null or o.created_at >= p_from)
       and (o.status not in ('pending', 'pending_approval', 'cancelled')
            or (o.status = 'cancelled' and o.stripe_payment_intent_id is not null
                and (o.accepted_at is not null or o.refunded_amount > 0)))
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
          from sourced group by source_id, is_booklet, name
         order by sum(revenue) desc, sum(redeemed) desc, sum(issued) desc, name limit 10) x),
    'orders', (
      select jsonb_build_object(
        'voucher', jsonb_build_object('orders', count(voucher_id), 'revenue_pence', coalesce(sum(net) filter (where voucher_id is not null), 0)),
        'regular', jsonb_build_object('orders', count(*) - count(voucher_id), 'revenue_pence', coalesce(sum(net) filter (where voucher_id is null), 0)))
        from sales)
  )
$$;

-- 5. Access ------------------------------------------------------------------------

revoke execute on function
  public.save_voucher_booklet(uuid, jsonb, jsonb), public.voucher_batch_summaries(uuid),
  public.voucher_batch_print(uuid), public.voucher_analytics(timestamptz)
from public, anon, authenticated;
grant execute on function
  public.save_voucher_booklet(uuid, jsonb, jsonb), public.voucher_batch_summaries(uuid),
  public.voucher_batch_print(uuid), public.voucher_analytics(timestamptz)
to service_role;
