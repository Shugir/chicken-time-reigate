-- A voucher that staff send to one chosen customer is emailed to them, whether or not they
-- ticked the marketing box. Until now it was refused, or went to their wallet only. Additive.
--
-- Somebody who has unsubscribed is still never emailed, and a group still only reaches the
-- customers who opted in.
--
--   VA005  an email batch in which nobody may be emailed

-- Why the mail service refused, so staff can see it.
alter table public.voucher_email_logs add column error text;

-- The one rule for who may be sent a voucher email.
create function public.voucher_email_allowed(p_user_id uuid, p_mode text) returns boolean
language sql stable set search_path = public, pg_temp as $$
  select marketing_email_allowed(p_user_id) or (p_mode = 'single_customer' and not exists (
    select 1 from customer_marketing_preferences where user_id = p_user_id and marketing_unsubscribed_at is not null))
$$;
revoke execute on function public.voucher_email_allowed(uuid, text) from public, anon, authenticated;
grant execute on function public.voucher_email_allowed(uuid, text) to service_role;

-- As in 20270102000000, except for that rule.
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
     where v_users[n] is not null and v_emails[n] <> '' and voucher_email_allowed(v_users[n], p_mode);
    -- A print batch has nobody to email. Anyone else must include somebody who may be.
    if not found and p_mode <> 'anonymous_print' then
      raise exception 'Nobody here may be emailed' using errcode = 'VA005';
    end if;
  end if;
  return v_batch;
end $$;

-- As in 20261230000000, except for that rule. It is checked again here because a customer may
-- have unsubscribed since the email was queued.
create or replace function public.claim_voucher_emails(p_batch_id uuid, p_run timestamptz, p_limit integer)
returns setof public.voucher_email_logs
language sql set search_path = public, pg_temp as $$
  update voucher_email_logs l set status = 'skipped'
   where l.batch_id = p_batch_id and l.status in ('queued', 'failed')
     and not voucher_email_allowed(l.user_id, (select b.issuance_mode from voucher_batches b where b.id = p_batch_id));

  update voucher_email_logs l
     set status = 'sending', last_attempt_at = now(), first_attempt_at = coalesce(l.first_attempt_at, now())
   where l.id in (
     select e.id from voucher_email_logs e
      where e.batch_id = p_batch_id
        and voucher_email_allowed(e.user_id, (select b.issuance_mode from voucher_batches b where b.id = p_batch_id))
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
