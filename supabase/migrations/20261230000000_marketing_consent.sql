-- Marketing email consent and unsubscribe (vouchers Phase 4.5). Additive.
--
-- Its own table rather than columns on profiles: customers may update every column of their
-- own profiles row, so they could rewrite when and how consent was given. Here they can only
-- read their own row. Every change goes through set_marketing_opt_in, run by the server.
--
-- No row means the customer never opted in.
--
--   VA005  an email batch in which nobody has opted in

create table public.customer_marketing_preferences (
  user_id                    uuid primary key references auth.users(id) on delete cascade,
  marketing_email_opt_in     boolean not null default false,
  marketing_opt_in_updated_at timestamptz not null default now(),
  marketing_unsubscribed_at  timestamptz,
  marketing_opt_in_source    text not null
    check (marketing_opt_in_source in ('signup', 'account', 'unsubscribe_link', 'admin')),
  check (not (marketing_email_opt_in and marketing_unsubscribed_at is not null))
);

alter table public.customer_marketing_preferences enable row level security;
create policy "marketing preferences: select own" on public.customer_marketing_preferences
  for select to authenticated using ((select auth.uid()) = user_id);
revoke all on table public.customer_marketing_preferences from anon, authenticated;
grant select on table public.customer_marketing_preferences to authenticated;
grant all on table public.customer_marketing_preferences to service_role;

-- The only way consent changes. Repeating the current choice changes nothing, so the record
-- keeps when and how it was really made. An account that no longer exists is ignored.
create function public.set_marketing_opt_in(p_user_id uuid, p_opt_in boolean, p_source text) returns void
language sql security definer set search_path = public, pg_temp as $$
  insert into customer_marketing_preferences as m
    (user_id, marketing_email_opt_in, marketing_unsubscribed_at, marketing_opt_in_source)
  select id, p_opt_in, case when not p_opt_in then now() end, p_source from auth.users where id = p_user_id
  on conflict (user_id) do update
     set marketing_email_opt_in = excluded.marketing_email_opt_in,
         marketing_opt_in_updated_at = now(),
         marketing_unsubscribed_at = excluded.marketing_unsubscribed_at,
         marketing_opt_in_source = excluded.marketing_opt_in_source
   where m.marketing_email_opt_in <> excluded.marketing_email_opt_in
      or (not excluded.marketing_email_opt_in and m.marketing_unsubscribed_at is null)
$$;

-- The one rule for who may be sent marketing email.
create function public.marketing_email_allowed(p_user_id uuid) returns boolean
language sql stable set search_path = public, pg_temp as $$
  select exists (
    select 1 from customer_marketing_preferences
     where user_id = p_user_id and marketing_email_opt_in and marketing_unsubscribed_at is null)
$$;

create function public.voucher_segment_counts(p_segment text) returns table (customers bigint, emailable bigint)
language sql stable set search_path = public, pg_temp as $$
  select count(*), count(*) filter (where marketing_email_allowed(user_id)) from voucher_segment_customers(p_segment)
$$;

-- An email that was queued, then not sent because the customer had opted out by then.
alter table public.voucher_email_logs
  drop constraint voucher_email_logs_status_check,
  add constraint voucher_email_logs_status_check
    check (status in ('queued', 'sending', 'sent', 'bounced', 'failed', 'skipped'));

-- As in 20261229000000, except that only customers who opted in get an email. Everybody still
-- gets the voucher in their wallet.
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
     where v_users[n] is not null and v_emails[n] <> '' and marketing_email_allowed(v_users[n]);
    -- A print batch has nobody to email. Anyone else must include somebody who agreed to it.
    if not found and p_mode <> 'anonymous_print' then
      raise exception 'Nobody has opted in to email' using errcode = 'VA005';
    end if;
  end if;
  return v_batch;
end $$;

-- As in 20261229000000, except that consent is checked again here: a customer may have opted
-- out since the email was queued.
create or replace function public.claim_voucher_emails(p_batch_id uuid, p_run timestamptz, p_limit integer)
returns setof public.voucher_email_logs
language sql set search_path = public, pg_temp as $$
  update voucher_email_logs l set status = 'skipped'
   where l.batch_id = p_batch_id and l.status in ('queued', 'failed') and not marketing_email_allowed(l.user_id);

  update voucher_email_logs l
     set status = 'sending', last_attempt_at = now(), first_attempt_at = coalesce(l.first_attempt_at, now())
   where l.id in (
     select e.id from voucher_email_logs e
      where e.batch_id = p_batch_id
        and marketing_email_allowed(e.user_id)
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

-- As in 20261130150000, plus the marketing choice made on the sign-up form.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_full_name text := NULLIF(BTRIM(COALESCE(NEW.raw_user_meta_data ->> 'full_name', NEW.raw_user_meta_data ->> 'name')), '');
  v_phone     text := NULLIF(BTRIM(NEW.raw_user_meta_data ->> 'phone'), '');
  v_line1     text := NULLIF(BTRIM(NEW.raw_user_meta_data ->> 'address_line1'), '');
  v_city      text := NULLIF(BTRIM(NEW.raw_user_meta_data ->> 'city'), '');
  v_postcode  text := UPPER(REPLACE(BTRIM(COALESCE(NEW.raw_user_meta_data ->> 'postcode', '')), ' ', ''));
BEGIN
  INSERT INTO public.profiles (id, full_name, phone)
  VALUES (NEW.id, v_full_name, v_phone)
  ON CONFLICT (id) DO NOTHING;

  -- Only when the customer actually gave a usable address. Otherwise they add one later.
  BEGIN
    -- A postcode has to be at least five characters before it can be split into the two
    -- blocks ("RH2" + "9AE"); anything shorter is refused here rather than stored.
    IF v_line1 IS NOT NULL AND v_city IS NOT NULL AND v_postcode IS NOT NULL AND length(v_postcode) >= 5 THEN
      INSERT INTO public.customer_addresses (
        user_id, label, recipient_name, phone,
        address_line1, address_line2, city, county, postcode, is_default
      ) VALUES (
        NEW.id,
        COALESCE(NULLIF(BTRIM(NEW.raw_user_meta_data ->> 'label'), ''), 'Home'),
        v_full_name,
        v_phone,
        v_line1,
        NULLIF(BTRIM(NEW.raw_user_meta_data ->> 'address_line2'), ''),
        v_city,
        NULLIF(BTRIM(NEW.raw_user_meta_data ->> 'county'), ''),
        -- "RH29AE" -> "RH2 9AE": the inward code is always the last three characters.
        left(v_postcode, length(v_postcode) - 3) || ' ' || right(v_postcode, 3),
        TRUE
      );
    END IF;
  EXCEPTION WHEN OTHERS THEN
    -- A bad address must never stop the account being created.
    NULL;
  END;

  -- The sign-up form's marketing box, which starts unticked. Only an explicit tick counts,
  -- and failing to record it must not stop the account being created either.
  BEGIN
    IF NEW.raw_user_meta_data ->> 'marketing_opt_in' = 'true' THEN
      PERFORM public.set_marketing_opt_in(NEW.id, true, 'signup');
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'Marketing consent not recorded for %: %', NEW.id, SQLERRM;
  END;

  RETURN NEW;
END;
$$;

revoke execute on function
  public.set_marketing_opt_in(uuid, boolean, text), public.marketing_email_allowed(uuid), public.voucher_segment_counts(text)
from public, anon, authenticated;
grant execute on function
  public.set_marketing_opt_in(uuid, boolean, text), public.marketing_email_allowed(uuid), public.voucher_segment_counts(text)
to service_role;
