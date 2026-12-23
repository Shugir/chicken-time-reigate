-- Deleting vouchers, batches, booklets and campaigns. Additive, apart from four replaced
-- functions. Service-role only; the API lets only an owner or admin reach the delete function.
--
-- Whatever was used on an order is archived (deleted_at), never removed: the redemption row
-- belongs to its voucher and is the order's only record of it. Everything else is removed.
--
--   VA008  a voucher in it is held by a checkout that can still be paid for
--   VA009  it is, or belongs to, the live signup welcome offer

-- 1. Archived rows ---------------------------------------------------------------
--
-- An archived row is always switched off, so every check that already refuses an inactive
-- campaign or booklet, or a revoked voucher, refuses it too.
alter table public.voucher_campaigns add column deleted_at timestamptz,
  add constraint voucher_campaigns_deleted_off check (deleted_at is null or not is_active);
alter table public.voucher_booklets add column deleted_at timestamptz,
  add constraint voucher_booklets_deleted_off check (deleted_at is null or not is_active);
alter table public.vouchers add column deleted_at timestamptz,
  add constraint vouchers_deleted_revoked check (deleted_at is null or status = 'revoked');
alter table public.voucher_batches add column deleted_at timestamptz;

-- 2. Deleting --------------------------------------------------------------------

-- p_kind is voucher, batch, booklet or campaign; p_ref is the code, or the id of the others.
-- All of it happens or none of it. Returns null when there is nothing there to delete, and
-- otherwise what was removed and what was archived. With p_preview it changes nothing and
-- names what stands in the way in `blocked`, so the confirmation counts by the same rules.
create function public.delete_voucher_record(p_kind text, p_ref text, p_preview boolean default false)
returns jsonb language plpgsql set search_path = public, pg_temp as $$
declare
  v_id           uuid;
  v_signup       boolean := false;
  v_ids          uuid[];
  v_kept         uuid[];           -- used on an order
  v_batches      uuid[] := '{}';
  v_kept_batches uuid[];
  v_booklets     uuid[] := '{}';   -- booklets that contain the campaign
  v_too_small    uuid[];           -- of those, the ones left with fewer than two vouchers
  v_blocked      text;
  v_result       jsonb;
begin
  -- The record is locked, then its vouchers, so nothing can be issued from it, or held or
  -- spent at a checkout, between the checks and the delete. Booklets are locked before
  -- campaigns, as issue_voucher_batch does.
  case p_kind
    when 'voucher' then
      select id into v_id from vouchers where code = p_ref::bpchar and deleted_at is null for update;
      v_ids := array[v_id];
    when 'batch' then
      select b.id, b.issuance_mode = 'signup_auto' and coalesce(c.is_signup_offer and c.is_active, false)
        into v_id, v_signup
        from voucher_batches b left join voucher_campaigns c on c.id = b.campaign_id
       where b.id = p_ref::uuid and b.deleted_at is null for update of b;
      v_ids := array(select id from vouchers where batch_id = v_id order by id for update);
      v_batches := array[v_id];
    when 'booklet' then
      select id into v_id from voucher_booklets where id = p_ref::uuid and deleted_at is null for update;
      v_batches := array(select id from voucher_batches where booklet_id = v_id order by id for update);
      v_ids := array(select id from vouchers where batch_id = any(v_batches) order by id for update);
    when 'campaign' then
      v_booklets := array(
        select id from voucher_booklets
         where id in (select booklet_id from voucher_booklet_slots where campaign_id = p_ref::uuid)
         order by id for update);
      select id, is_signup_offer and is_active into v_id, v_signup
        from voucher_campaigns where id = p_ref::uuid and deleted_at is null for update;
      v_ids := array(select id from vouchers where campaign_id = v_id order by id for update);
      -- Its own batches, and any booklet batch with nothing else left in it.
      v_batches := array(
        select b.id from voucher_batches b
         where b.campaign_id = v_id
            or (b.id in (select batch_id from vouchers where id = any(v_ids))
                and not exists (select 1 from vouchers v
                                 where v.batch_id = b.id and v.campaign_id <> v_id and v.deleted_at is null)));
  end case;
  if v_id is null then return null; end if;

  -- A voucher that was given back, or whose paid order has not been matched to it yet, has
  -- still been on a real order.
  v_kept := array(
    select v.id from unnest(v_ids) v(id)
     where exists (
       select 1 from voucher_redemptions r left join orders o on o.id = r.order_id
        where r.voucher_id = v.id
          and (r.state in ('redeemed', 'refunded') or o.status not in ('pending', 'cancelled', 'failed'))));
  v_kept_batches := array(
    select b.id from unnest(v_batches) b(id)
     where exists (select 1 from vouchers v
                    where v.batch_id = b.id and (v.id = any(v_kept) or not v.id = any(v_ids))));
  v_too_small := array(
    select k.id from unnest(v_booklets) k(id)
     where (select count(*) from voucher_booklet_slots s where s.booklet_id = k.id and s.campaign_id <> v_id) < 2);

  if v_signup then
    v_blocked := 'signup_offer';
  elsif exists (
    select 1 from voucher_redemptions
     where voucher_id = any(v_ids) and state = 'reserved' and reserved_until >= now()
  ) then
    v_blocked := 'in_checkout';
  end if;

  v_result := jsonb_build_object(
    'archived', cardinality(v_kept) > 0,
    'deleted_codes', cardinality(v_ids) - cardinality(v_kept),
    'archived_codes', (select count(*) from vouchers where id = any(v_kept) and deleted_at is null),
    'deleted_batches', cardinality(v_batches) - cardinality(v_kept_batches),
    'archived_batches', (select count(*) from voucher_batches where id = any(v_kept_batches) and deleted_at is null),
    'booklets', (select count(*) from voucher_booklets where id = any(v_booklets) and deleted_at is null),
    'booklets_switched_off', (select count(*) from voucher_booklets where id = any(v_too_small) and is_active));
  if p_preview then return v_result || jsonb_build_object('blocked', v_blocked); end if;
  if v_blocked = 'signup_offer' then raise exception 'It is the live signup offer' using errcode = 'VA009'; end if;
  if v_blocked = 'in_checkout' then raise exception 'A voucher is held by a checkout' using errcode = 'VA008'; end if;

  if p_kind = 'campaign' then
    delete from voucher_booklet_slots where campaign_id = v_id;
    update voucher_booklets set is_active = false where id = any(v_too_small) and is_active;
  end if;

  update vouchers set status = 'revoked', deleted_at = now() where id = any(v_kept) and deleted_at is null;
  delete from vouchers where id = any(v_ids) and not id = any(v_kept);
  update voucher_batches set deleted_at = now() where id = any(v_kept_batches) and deleted_at is null;
  -- Takes their email log with them.
  delete from voucher_batches where id = any(v_batches) and not id = any(v_kept_batches);

  if p_kind = 'booklet' then
    if cardinality(v_kept) > 0 then update voucher_booklets set is_active = false, deleted_at = now() where id = v_id;
    else delete from voucher_booklets where id = v_id; end if;
  elsif p_kind = 'campaign' then
    if cardinality(v_kept) > 0 then update voucher_campaigns set is_active = false, deleted_at = now() where id = v_id;
    else delete from voucher_campaigns where id = v_id; end if;
  end if;
  return v_result;
end $$;

-- 3. Existing functions, now without archived rows --------------------------------
--
-- voucher_analytics is not one of them: what was archived still cost and earned money.

-- As in 20270102000000, except that an archived booklet or campaign counts as missing.
create or replace function public.save_voucher_booklet(p_id uuid, p_booklet jsonb, p_slots jsonb) returns uuid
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
     where id = p_id and deleted_at is null returning id into v_id;
    if v_id is null then return null; end if;
    delete from voucher_booklet_slots where booklet_id = v_id;
  end if;

  insert into voucher_booklet_slots (booklet_id, campaign_id, slot_order, label, start_offset_days, duration_days)
  select v_id, (s.slot->>'campaign_id')::uuid, s.n, s.slot->>'label',
         (s.slot->>'start_offset_days')::int, (s.slot->>'duration_days')::int
    from jsonb_array_elements(p_slots) with ordinality s(slot, n);
  if exists (select 1 from voucher_booklet_slots s join voucher_campaigns c on c.id = s.campaign_id
              where s.booklet_id = v_id and c.deleted_at is not null) then
    raise exception 'Campaign no longer exists' using errcode = 'foreign_key_violation';
  end if;
  return v_id;
end $$;

-- As in 20270102000000, without archived batches and codes.
create or replace function public.voucher_batch_summaries(p_batch_id uuid default null)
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
       from vouchers where batch_id = b.id and deleted_at is null) v
   cross join lateral (
     select count(*) filter (where status = 'sent')    as sent,
            count(*) filter (where status = 'queued')  as unsent,
            count(*) filter (where status in ('failed', 'bounced')) as failed,
            count(*) filter (where status = 'sending') as unconfirmed
       from voucher_email_logs where batch_id = b.id) e
   where (p_batch_id is null or b.id = p_batch_id) and b.deleted_at is null
   order by b.created_at desc
   limit 200
$$;

-- As in 20270102000000, without archived codes.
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
   where v.batch_id = p_batch_id and v.deleted_at is null
$$;

-- As in 20270102000000, without archived batches and codes.
create or replace function public.voucher_batch_print(p_batch_id uuid) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  with codes as (
    select v.*, v.status = 'active' and v.expires_at > now() and v.uses_count + v.reserved_count < v.max_uses
                and v.claimed_at is null as printable
      from vouchers v where v.batch_id = p_batch_id and v.deleted_at is null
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
   where b.id = p_batch_id and b.deleted_at is null
$$;

-- 4. Access ------------------------------------------------------------------------

revoke execute on function public.delete_voucher_record(text, text, boolean) from public, anon, authenticated;
grant execute on function public.delete_voucher_record(text, text, boolean) to service_role;
