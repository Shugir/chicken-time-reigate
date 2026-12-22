-- Voucher admin (Phase 4): issuing, bulk email and support tools. Additive, apart from one
-- widened check constraint. Everything here is service-role only; the admin API routes
-- check the member of staff first.
--
-- Functions, not API-side queries, because PostgREST returns at most 1,000 rows and because
-- issuing a batch, taking emails to send and swapping the signup offer must each be atomic.
-- The four that read auth.users are security definer: service_role has no access to it.
--
--   VA001  more codes needed than supplied (the segment grew since it was counted)
--   VA002  nobody to issue to
--   VA003  the voucher is revoked, which is final
--   VA004  the campaign is missing or inactive

-- 1. Email log: what a retry needs to know --------------------------------------
--
-- 'sending' is a row some request has taken. It stays that way when the outcome is unknown
-- (a crash or a lost reply), so that it is never mistaken for one that is safe to resend.
alter table public.voucher_email_logs
  drop constraint voucher_email_logs_status_check,
  add constraint voucher_email_logs_status_check
    check (status in ('queued', 'sending', 'sent', 'bounced', 'failed')),
  add column first_attempt_at timestamptz,
  add column last_attempt_at  timestamptz;

-- 2. Customers ------------------------------------------------------------------

-- Who a segment means today. An order counts under the same rule as "first order only" in
-- reserve_voucher. Staff, and accounts that never confirmed their email, are left out.
create function public.voucher_segment_customers(p_segment text)
returns table (user_id uuid, email text)
language sql stable security definer set search_path = public, pg_temp as $$
  with customers as (
    select u.id, u.email::text as email, count(o.id) as orders, max(o.created_at) as last_order
      from auth.users u
      left join orders o on o.user_id = u.id and o.status not in ('pending', 'cancelled', 'failed')
     where u.email <> '' and u.email_confirmed_at is not null and u.deleted_at is null
       and (u.banned_until is null or u.banned_until < now())
       and not exists (
         select 1 from staff_permissions s where s.user_id = u.id or lower(s.email) = lower(u.email))
     group by u.id
  )
  select id, email from customers
   where case p_segment
           when 'all'       then true
           when 'lapsed_30' then last_order < now() - interval '30 days'
           when 'vip_5'     then orders >= 5
           when 'no_orders' then orders = 0
           else false
         end
   order by id
$$;

-- Support search: by id, by part of a name or email, or by UK phone (its last 10 digits,
-- so every way of writing the number matches).
create function public.voucher_find_customers(
  p_text text default null, p_phone_digits text default null, p_ids uuid[] default null
) returns table (user_id uuid, email text, full_name text, phone text)
language sql stable security definer set search_path = public, pg_temp as $$
  select u.id, u.email::text, p.full_name, p.phone
    from auth.users u left join profiles p on p.id = u.id
   where u.deleted_at is null and (
     u.id = any(p_ids)
     or (p_text <> '' and (
          position(lower(p_text) in lower(u.email)) > 0 or position(lower(p_text) in lower(p.full_name)) > 0))
     or (length(p_phone_digits) = 10 and right(regexp_replace(p.phone, '\D', '', 'g'), 10) = p_phone_digits)
   )
   order by u.email
   limit 200
$$;

-- 3. Issuing --------------------------------------------------------------------

-- Writes the batch, its codes and its email queue together, or nothing. p_id is chosen by
-- the browser, so a repeated request returns the batch it already made.
--
-- p_offers is [{campaign_id, valid_from, expires_at}]: one entry for a single campaign, and
-- one per slot for a booklet, whose codes then share a booklet_group_id.
create function public.issue_voucher_batch(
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

  insert into vouchers (code, batch_id, campaign_id, booklet_group_id, assigned_user_id, max_uses, valid_from, expires_at)
  select p_codes[(p.n - 1) * v_offers + o.n], p_id, c.id, v_groups[p.n], p.user_id,
         coalesce(p_max_uses, c.default_max_uses),
         (o.offer->>'valid_from')::timestamptz, (o.offer->>'expires_at')::timestamptz
    from unnest(v_users) with ordinality p(user_id, n)
   cross join jsonb_array_elements(p_offers) with ordinality o(offer, n)
    join voucher_campaigns c on c.id = (o.offer->>'campaign_id')::uuid;

  if p_email then
    insert into voucher_email_logs (batch_id, user_id, recipient_email, booklet_group_id)
    select p_id, v_users[n], v_emails[n], v_groups[n]
      from generate_series(1, v_people) n
     where v_users[n] is not null and v_emails[n] <> '';
  end if;
  return v_batch;
end $$;

-- One row per batch, newest first, with the counts the history table shows.
create function public.voucher_batch_summaries(p_batch_id uuid default null)
returns table (
  id uuid, batch_name text, issuance_mode text, offer_name text, created_at timestamptz,
  issued bigint, redeemed bigint, revoked bigint,
  emails_sent bigint, emails_unsent bigint, emails_failed bigint, emails_unconfirmed bigint
)
language sql stable set search_path = public, pg_temp as $$
  select b.id, b.batch_name, b.issuance_mode, coalesce(c.name, k.title), b.created_at,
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

-- As one JSON value, so a batch of over 1,000 codes is not cut short.
create function public.voucher_batch_export(p_batch_id uuid) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'code', v.code, 'offer', c.name, 'title', c.customer_title, 'status', v.status,
           'uses', v.uses_count, 'max_uses', v.max_uses, 'valid_from', v.valid_from, 'expires_at', v.expires_at,
           'customer_name', p.full_name, 'customer_email', u.email
         ) order by v.created_at, v.code), '[]')
    from vouchers v
    join voucher_campaigns c on c.id = v.campaign_id
    left join auth.users u on u.id = v.assigned_user_id
    left join profiles p on p.id = v.assigned_user_id
   where v.batch_id = p_batch_id
$$;

-- 4. Email dispatch ---------------------------------------------------------------

-- Takes the next few emails of a batch; two requests can never take the same one. p_run is
-- when this pass began, so an address that keeps failing is tried once per pass.
--
-- An email of unknown outcome is offered again after 5 minutes, while the mail provider
-- still remembers its idempotency key (24 hours) and will not deliver it twice. After 23
-- hours it is left alone for good: a missed email beats a second one.
create function public.claim_voucher_emails(p_batch_id uuid, p_run timestamptz, p_limit integer)
returns setof public.voucher_email_logs
language sql set search_path = public, pg_temp as $$
  update voucher_email_logs l
     set status = 'sending', last_attempt_at = now(), first_attempt_at = coalesce(l.first_attempt_at, now())
   where l.id in (
     select e.id from voucher_email_logs e
      where e.batch_id = p_batch_id
        and (e.last_attempt_at is null or e.last_attempt_at < p_run)
        and (e.status in ('queued', 'failed') or (
              e.status = 'sending' and e.last_attempt_at < now() - interval '5 minutes'
              and e.first_attempt_at > now() - interval '23 hours'))
        -- Never advertise a voucher that has since been revoked, paused, spent or run out.
        and exists (
          select 1 from vouchers v
           where v.batch_id = e.batch_id and v.assigned_user_id = e.user_id
             and v.status = 'active' and v.expires_at > now() and v.uses_count < v.max_uses)
      order by e.created_at, e.id
      limit p_limit
      for update skip locked)
  returning l.*
$$;

-- 5. Signup offer and support overrides -------------------------------------------

-- Makes one campaign the signup offer, or none. The old one is dropped first, in the same
-- transaction, so the one-live-offer index never sees two.
create function public.set_signup_offer(p_campaign_id uuid default null) returns void
language plpgsql set search_path = public, pg_temp as $$
begin
  perform pg_advisory_xact_lock(hashtext('voucher_signup_offer'));
  update voucher_campaigns set is_signup_offer = false
   where is_signup_offer and is_active and id is distinct from p_campaign_id;
  if p_campaign_id is null then return; end if;
  update voucher_campaigns set is_signup_offer = true where id = p_campaign_id and is_active;
  if not found then raise exception 'Campaign is missing or inactive' using errcode = 'VA004'; end if;
end $$;

-- One support action on one code. Relative changes are made here so that two members of
-- staff acting together cannot overwrite each other.
create function public.adjust_voucher(p_code text, p_action text) returns public.vouchers
language plpgsql set search_path = public, pg_temp as $$
declare v_voucher vouchers%rowtype;
begin
  select * into v_voucher from vouchers where code = p_code for update;
  if not found then raise exception 'Voucher not found' using errcode = 'VC001'; end if;
  if v_voucher.status = 'revoked' then
    if p_action = 'revoke' then return v_voucher; end if;
    raise exception 'Voucher is revoked' using errcode = 'VA003';
  end if;
  update vouchers set
    -- An expired code gets seven days from today, or the extension could already be over.
    expires_at = case when p_action = 'extend' then greatest(expires_at, now()) + interval '7 days' else expires_at end,
    max_uses   = max_uses + (p_action = 'add_use')::int,
    status     = case p_action when 'pause' then 'paused' when 'resume' then 'active' when 'revoke' then 'revoked'
                 else status::text end::voucher_status
  where id = v_voucher.id returning * into v_voucher;
  return v_voucher;
end $$;

-- 6. Access -----------------------------------------------------------------------

revoke execute on function
  public.voucher_segment_customers(text), public.voucher_find_customers(text, text, uuid[]),
  public.issue_voucher_batch(uuid, text, text, uuid, uuid, uuid, jsonb, text[], integer, uuid, text, integer, boolean),
  public.voucher_batch_summaries(uuid), public.voucher_batch_export(uuid),
  public.claim_voucher_emails(uuid, timestamptz, integer),
  public.set_signup_offer(uuid), public.adjust_voucher(text, text)
from public, anon, authenticated;
grant execute on function
  public.voucher_segment_customers(text), public.voucher_find_customers(text, text, uuid[]),
  public.issue_voucher_batch(uuid, text, text, uuid, uuid, uuid, jsonb, text[], integer, uuid, text, integer, boolean),
  public.voucher_batch_summaries(uuid), public.voucher_batch_export(uuid),
  public.claim_voucher_emails(uuid, timestamptz, integer),
  public.set_signup_offer(uuid), public.adjust_voucher(text, text)
to service_role;
