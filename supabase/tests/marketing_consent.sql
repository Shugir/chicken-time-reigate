-- Marketing consent, checked against a real database. Rolls everything back.
--   docker exec -i supabase_db_chicken-time-reigate psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/marketing_consent.sql
begin;

create function pg_temp.expect_error(p_sql text, p_state text) returns void language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    if sqlstate = p_state then return; end if;
    raise exception 'expected %, got % (%) from: %', p_state, sqlstate, sqlerrm, p_sql;
  end;
  raise exception 'expected %, got success from: %', p_state, p_sql;
end $$;

create function pg_temp.new_user(p_meta jsonb default '{}') returns uuid language plpgsql as $$
declare u uuid := gen_random_uuid();
begin
  insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values (u, u || '@example.test', now(), p_meta);
  return u;
end $$;

create function pg_temp.issue(p_batch uuid, p_campaign uuid, p_email boolean, p_user uuid default null) returns void language sql as $$
  select issue_voucher_batch(p_batch, 'x', case when p_user is null then 'bulk_segment' else 'single_customer' end, null, p_campaign, null,
    jsonb_build_array(jsonb_build_object('campaign_id', p_campaign, 'valid_from', now(), 'expires_at', now() + interval '30 days')),
    (select array_agg(lpad((900000000000 + (random() * 9e10)::bigint + n)::text, 12, '0'))
       from generate_series(1, greatest(1, (select count(*) from voucher_segment_customers('no_orders')))) n),
    p_user_id => p_user, p_segment => 'no_orders', p_email => p_email)
$$;

do $$
declare
  yes uuid; never uuid; gone uuid; odd uuid; c uuid; b uuid; n bigint; m customer_marketing_preferences; fn regprocedure;
begin
  -- Nobody already in this database may count towards what follows.
  delete from customer_marketing_preferences;

  -- Sign-up: only an explicit tick is consent.
  yes := pg_temp.new_user('{"marketing_opt_in": "true"}'); never := pg_temp.new_user();
  odd := pg_temp.new_user('{"marketing_opt_in": "on"}'); gone := pg_temp.new_user('{"marketing_opt_in": "true"}');
  select * into m from customer_marketing_preferences where user_id = yes;
  assert m.marketing_email_opt_in and m.marketing_opt_in_source = 'signup' and m.marketing_unsubscribed_at is null, 'ticked';
  assert not exists (select 1 from customer_marketing_preferences where user_id in (never, odd)), 'not ticked';
  assert exists (select 1 from profiles where id = yes) and exists (select 1 from profiles where id = never), 'profiles still made';

  -- Changing it. A repeat keeps the original record.
  update customer_marketing_preferences set marketing_opt_in_updated_at = '2026-01-01' where user_id = yes;
  perform set_marketing_opt_in(yes, true, 'account');
  assert (select marketing_opt_in_source = 'signup' and marketing_opt_in_updated_at = '2026-01-01' from customer_marketing_preferences where user_id = yes), 'repeat opt-in';
  perform set_marketing_opt_in(gone, false, 'unsubscribe_link');
  select * into m from customer_marketing_preferences where user_id = gone;
  assert not m.marketing_email_opt_in and m.marketing_unsubscribed_at = now() and m.marketing_opt_in_source = 'unsubscribe_link', 'unsubscribed';
  perform set_marketing_opt_in(gone, true, 'account');
  assert marketing_email_allowed(gone) and (select marketing_unsubscribed_at is null from customer_marketing_preferences where user_id = gone), 'opted back in';
  update customer_marketing_preferences set marketing_email_opt_in = false, marketing_unsubscribed_at = '2026-01-01' where user_id = gone;
  perform set_marketing_opt_in(gone, false, 'account');
  assert (select marketing_unsubscribed_at = '2026-01-01' from customer_marketing_preferences where user_id = gone), 'repeat unsubscribe';
  perform set_marketing_opt_in(gen_random_uuid(), false, 'unsubscribe_link');  -- a closed account: no error
  perform pg_temp.expect_error(format('select set_marketing_opt_in(%L, true, ''guess'')', never), '23514');
  perform pg_temp.expect_error(format('update customer_marketing_preferences set marketing_unsubscribed_at = now() where user_id = %L', yes), '23514');

  -- Issuing: the whole group gets the voucher, only those who opted in get an email.
  insert into voucher_campaigns (name, customer_title, offer_type, discount_pence) values ('a', '£5 off', 'fixed_cart', 500) returning id into c;
  select count(*) into n from voucher_segment_customers('no_orders');
  assert n >= 4 and (select customers = n and emailable = 1 from voucher_segment_counts('no_orders')), 'counts';
  b := gen_random_uuid(); perform pg_temp.issue(b, c, true);
  assert (select count(*) from vouchers where batch_id = b) = n, 'everyone has the voucher';
  assert (select array_agg(user_id) from voucher_email_logs where batch_id = b) = array[yes], 'one email';

  -- Opting out after the email was queued still counts.
  perform set_marketing_opt_in(yes, false, 'unsubscribe_link');
  assert not exists (select 1 from claim_voucher_emails(b, now(), 100)), 'not sent';
  assert (select status from voucher_email_logs where batch_id = b) = 'skipped', 'and not left waiting';

  -- Nobody opted in: no email batch at all, but wallet-only still works.
  b := gen_random_uuid();
  perform pg_temp.expect_error(format('select pg_temp.issue(%L, %L, true)', b, c), 'VA005');
  perform pg_temp.expect_error(format('select pg_temp.issue(%L, %L, true, %L)', b, c, gone), 'VA005');
  assert not exists (select 1 from voucher_batches where id = b), 'a refused batch leaves nothing behind';
  perform pg_temp.issue(b, c, false);
  assert (select count(*) from vouchers where batch_id = b) = n and not exists (select 1 from voucher_email_logs where batch_id = b), 'wallet only';

  -- One customer chosen by staff is emailed without having opted in, until they unsubscribe.
  b := gen_random_uuid(); perform pg_temp.issue(b, c, true, never);
  assert (select status = 'queued' and recipient_email = never || '@example.test' from voucher_email_logs where batch_id = b), 'chosen customer queued';
  assert (select array_agg(user_id) from claim_voucher_emails(b, now(), 5)) = array[never], 'chosen customer claimed';
  b := gen_random_uuid(); perform pg_temp.issue(b, c, true, odd);
  perform set_marketing_opt_in(odd, false, 'unsubscribe_link');
  assert not exists (select 1 from claim_voucher_emails(b, now(), 5)), 'unsubscribed since';
  assert (select status from voucher_email_logs where batch_id = b) = 'skipped', 'and marked so';
  assert (select count(*) from vouchers where batch_id = b) = 1, 'still in the wallet';

  -- Customers read their own row and nothing else, and can change none of it directly.
  perform set_config('request.jwt.claims', json_build_object('sub', yes, 'role', 'authenticated')::text, true);
  set local role authenticated;
  assert (select array_agg(user_id) from customer_marketing_preferences) = array[yes], 'own row only';
  perform pg_temp.expect_error(format('update customer_marketing_preferences set marketing_email_opt_in = true where user_id = %L', yes), '42501');
  perform pg_temp.expect_error(format('insert into customer_marketing_preferences (user_id, marketing_opt_in_source) values (%L, ''admin'')', yes), '42501');
  perform pg_temp.expect_error(format('delete from customer_marketing_preferences where user_id = %L', yes), '42501');
  perform pg_temp.expect_error(format('select set_marketing_opt_in(%L, true, ''account'')', gone), '42501');
  reset role;
  set local role anon;
  perform pg_temp.expect_error('select 1 from customer_marketing_preferences', '42501');
  reset role;

  for fn in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in (
    'set_marketing_opt_in', 'marketing_email_allowed', 'voucher_email_allowed', 'voucher_segment_counts', 'issue_voucher_batch', 'claim_voucher_emails', 'handle_new_user')
  loop
    assert not has_function_privilege('anon', fn, 'execute') and not has_function_privilege('authenticated', fn, 'execute'), fn::text;
  end loop;

  -- And it works for the role the server really uses.
  set local role service_role;
  perform set_marketing_opt_in(yes, true, 'admin');
  assert (select emailable from voucher_segment_counts('no_orders')) = 1, 'server counts';
  b := gen_random_uuid(); perform pg_temp.issue(b, c, true, yes);
  assert (select count(*) from claim_voucher_emails(b, now(), 5)) = 1, 'server claims';
  reset role;

  -- Closing the account takes the record with it.
  delete from auth.users where id = gone;
  assert not exists (select 1 from customer_marketing_preferences where user_id = gone), 'removed with the account';
  raise notice 'marketing_consent: all checks passed';
end $$;

rollback;
