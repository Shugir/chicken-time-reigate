-- Voucher admin functions, checked against a real database. Rolls everything back.
--   docker exec -i supabase_db_chicken-time-reigate psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/voucher_admin.sql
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

create function pg_temp.new_user(p_orders int, p_last interval default '1 day', p_status order_status default 'delivered', p_confirmed boolean default true)
returns uuid language plpgsql as $$
declare u uuid := gen_random_uuid();
begin
  insert into auth.users (id, email, email_confirmed_at) values (u, u || '@example.test', case when p_confirmed then now() end);
  insert into orders (user_id, status, total_amount, created_at)
    select u, p_status, 20, now() - p_last - n * interval '1 day' from generate_series(0, p_orders - 1) n;
  return u;
end $$;

create function pg_temp.segments(p_user uuid) returns text language sql as $$
  select coalesce(string_agg(s, ',' order by s), '') from unnest(array['all', 'lapsed_30', 'no_orders', 'vip_5', 'bogus']) s
   where exists (select 1 from voucher_segment_customers(s) where user_id = p_user)
$$;

create function pg_temp.offer(p_campaign uuid) returns jsonb language sql as $$
  select jsonb_build_array(jsonb_build_object('campaign_id', p_campaign, 'valid_from', now(), 'expires_at', now() + interval '30 days'))
$$;

create function pg_temp.codes(p_n int) returns text[] language sql as $$
  select array_agg(lpad((900000000000 + (random() * 9e10)::bigint + n)::text, 12, '0')) from generate_series(1, p_n) n
$$;

create function pg_temp.claimed(p_batch uuid, p_run timestamptz) returns bigint language sql as $$
  select count(*) from claim_voucher_emails(p_batch, p_run, 100)
$$;

do $$
declare
  fresh uuid := pg_temp.new_user(0); one uuid := pg_temp.new_user(1); lapsed uuid := pg_temp.new_user(2, '40 days');
  vip uuid := pg_temp.new_user(5); unpaid uuid := pg_temp.new_user(6, '1 day', 'cancelled');
  unconfirmed uuid := pg_temp.new_user(0, '1 day', 'delivered', false); staff uuid := pg_temp.new_user(0);
  c uuid; c2 uuid; off uuid; b uuid; b2 uuid; batch voucher_batches; n bigint; v vouchers; before timestamptz; fn regprocedure;
begin
  insert into staff_permissions (email, role) values (staff || '@EXAMPLE.test', 'staff');

  -- Segments.
  assert pg_temp.segments(fresh) = 'all,no_orders', 'no orders';
  assert pg_temp.segments(one) = 'all', 'recent customer';
  assert pg_temp.segments(lapsed) = 'all,lapsed_30', 'lapsed';
  assert pg_temp.segments(vip) = 'all,vip_5', 'vip';
  assert pg_temp.segments(unpaid) = 'all,no_orders', 'cancelled orders do not count';
  assert pg_temp.segments(unconfirmed) = '' and pg_temp.segments(staff) = '', 'unconfirmed and staff are left out';

  -- Customer search: name, email, phone in any spelling.
  insert into profiles (id, full_name, phone) values (one, 'Zebedee Quill', '+44 7700 900999')
    on conflict (id) do update set full_name = excluded.full_name, phone = excluded.phone;
  assert (select user_id from voucher_find_customers('bedee q')) = one, 'by name';
  assert (select user_id from voucher_find_customers(one::text)) = one, 'by email';
  assert (select user_id from voucher_find_customers(null, '7700900999')) = one, 'by phone';
  assert not exists (select 1 from voucher_find_customers('')), 'blank search finds nobody';

  -- Issuing.
  insert into voucher_campaigns (name, customer_title, offer_type, discount_pence, default_max_uses)
    values ('a', '£5 off', 'fixed_cart', 500, 2) returning id into c;
  insert into voucher_campaigns (name, customer_title, offer_type, discount_pence) values ('b', '£3 off', 'fixed_cart', 300) returning id into c2;
  insert into voucher_campaigns (name, customer_title, offer_type, discount_pence, is_active) values ('off', '£1 off', 'fixed_cart', 100, false) returning id into off;

  b := gen_random_uuid();
  perform pg_temp.expect_error(format('select issue_voucher_batch(%L, ''x'', ''anonymous_print'', null, %L, null, pg_temp.offer(%L), pg_temp.codes(2), p_quantity => 3)', b, c, c), 'VA001');
  perform pg_temp.expect_error(format('select issue_voucher_batch(%L, ''x'', ''single_customer'', null, %L, null, pg_temp.offer(%L), pg_temp.codes(2), p_user_id => %L)', b, c, c, gen_random_uuid()), 'VA002');
  perform pg_temp.expect_error(format('select issue_voucher_batch(%L, ''x'', ''anonymous_print'', null, %L, null, pg_temp.offer(%L), pg_temp.codes(2), p_quantity => 2)', b, off, off), 'VA004');
  assert not exists (select 1 from voucher_batches where id = b), 'a refused batch leaves nothing behind';

  batch := issue_voucher_batch(b, 'print', 'anonymous_print', null, c, null, pg_temp.offer(c), pg_temp.codes(5), p_quantity => 3, p_max_uses => 4, p_email => true);
  assert batch.total_codes = 3 and (select count(*) from vouchers where batch_id = b and assigned_user_id is null and max_uses = 4) = 3, 'print batch';
  assert not exists (select 1 from voucher_email_logs where batch_id = b), 'nobody to email';
  perform issue_voucher_batch(b, 'again', 'anonymous_print', null, c, null, pg_temp.offer(c), pg_temp.codes(5), p_quantity => 3);
  assert (select count(*) from vouchers where batch_id = b) = 3, 'a repeated request issues nothing more';

  -- Everyone here agrees to email; who may be emailed is covered by marketing_consent.sql.
  perform set_marketing_opt_in(user_id, true, 'admin') from voucher_segment_customers('all');
  b := gen_random_uuid();
  select count(*) into n from voucher_segment_customers('no_orders');
  perform issue_voucher_batch(b, 'seg', 'bulk_segment', null, c, null, pg_temp.offer(c), pg_temp.codes(n::int), p_segment => 'no_orders', p_email => true);
  assert (select count(*) from vouchers where batch_id = b and max_uses = 2) = n, 'one each, with the campaign''s own use limit';
  assert (select count(*) from voucher_email_logs where batch_id = b and status = 'queued') = n, 'one email queued each';

  -- Two offers at once (what a booklet will send) share a group per customer.
  b2 := gen_random_uuid();
  perform issue_voucher_batch(b2, 'pair', 'single_customer', null, c, null, pg_temp.offer(c) || pg_temp.offer(c2), pg_temp.codes(2), p_user_id => one, p_email => true);
  assert (select count(*) = 2 and count(distinct campaign_id) = 2 and count(distinct booklet_group_id) = 1 from vouchers where batch_id = b2), 'grouped';
  assert (select count(*) from voucher_email_logs where batch_id = b2) = 1, 'one email for the pair';

  -- Dispatch: nothing is taken twice, sent is final, failures wait for the next pass.
  -- now() is fixed inside a transaction, so time is moved by editing the log instead.
  assert pg_temp.claimed(b2, now()) = 1 and pg_temp.claimed(b2, now()) = 0, 'taken once';
  update voucher_email_logs set status = 'failed', last_attempt_at = now() - interval '1 second' where batch_id = b2;
  assert pg_temp.claimed(b2, now() - interval '1 minute') = 0, 'a failure is not retried in the same pass';
  assert pg_temp.claimed(b2, now()) = 1, 'but is in the next';
  update voucher_email_logs set status = 'sending', last_attempt_at = now() - interval '1 minute' where batch_id = b2;
  assert pg_temp.claimed(b2, now()) = 0, 'an email in flight is left alone';
  update voucher_email_logs set last_attempt_at = now() - interval '6 minutes', first_attempt_at = now() - interval '6 minutes' where batch_id = b2;
  assert pg_temp.claimed(b2, now()) = 1, 'an unknown outcome is retried while the provider can spot the repeat';
  update voucher_email_logs set status = 'sending', last_attempt_at = now() - interval '6 minutes', first_attempt_at = now() - interval '24 hours' where batch_id = b2;
  assert pg_temp.claimed(b2, now()) = 0, 'and never after that';
  update voucher_email_logs set status = 'sent' where batch_id = b2;
  assert pg_temp.claimed(b2, now()) = 0, 'sent is final';
  update voucher_email_logs set status = 'queued', last_attempt_at = null, first_attempt_at = null where batch_id = b2;
  update vouchers set status = 'revoked' where batch_id = b2;
  assert pg_temp.claimed(b2, now()) = 0, 'a revoked voucher is not advertised';

  select issued into n from voucher_batch_summaries(b2);
  assert n = 2 and (select revoked = 2 and emails_unsent = 1 and offer_name = 'a' from voucher_batch_summaries(b2)), 'summary';
  assert jsonb_array_length(voucher_batch_export(b2)) = 2 and voucher_batch_export(b2)->0->>'customer_name' = 'Zebedee Quill', 'export';

  -- Signup offer: always at most one, and swapping keeps the retired one's flag.
  perform set_signup_offer(c); perform set_signup_offer(c); perform set_signup_offer(c2);
  assert (select array_agg(id) from voucher_campaigns where is_signup_offer and is_active) = array[c2], 'swapped';
  perform pg_temp.expect_error(format('update voucher_campaigns set is_signup_offer = true where id = %L', c), '23505');
  perform pg_temp.expect_error(format('select set_signup_offer(%L)', off), 'VA004');
  assert (select is_signup_offer from voucher_campaigns where id = c2), 'a refused swap changes nothing';
  perform set_signup_offer(null);
  assert not exists (select 1 from voucher_campaigns where is_signup_offer and is_active), 'none';

  -- Overrides.
  insert into vouchers (code, campaign_id, valid_from, expires_at) values ('800000000001', c, now() - interval '9 days', now() - interval '2 days');
  v := adjust_voucher('800000000001', 'extend');
  assert v.expires_at = now() + interval '7 days', 'an expired code gets a full week from now';
  before := v.expires_at; v := adjust_voucher('800000000001', 'extend');
  assert v.expires_at = before + interval '7 days', 'a live one gets a week more';
  assert (adjust_voucher('800000000001', 'add_use')).max_uses = 2, 'one more use';
  assert (adjust_voucher('800000000001', 'pause')).status = 'paused' and (adjust_voucher('800000000001', 'resume')).status = 'active', 'pause and resume';
  assert (adjust_voucher('800000000001', 'revoke')).status = 'revoked', 'revoke';
  perform pg_temp.expect_error('select adjust_voucher(''800000000001'', ''resume'')', 'VA003');
  perform pg_temp.expect_error('select adjust_voucher(''800000000002'', ''pause'')', 'VC001');

  -- None of this is reachable from the public API roles.
  for fn in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in (
    'voucher_segment_customers', 'voucher_find_customers', 'issue_voucher_batch', 'voucher_batch_summaries',
    'voucher_batch_export', 'claim_voucher_emails', 'set_signup_offer', 'adjust_voucher')
  loop
    assert not has_function_privilege('anon', fn, 'execute') and not has_function_privilege('authenticated', fn, 'execute'), fn::text;
    assert has_function_privilege('service_role', fn, 'execute'), fn::text;
  end loop;
  -- And all of it works for the role the server really uses.
  set local role service_role;
  assert (select count(*) from voucher_segment_customers('all')) > 0 and (select count(*) from voucher_find_customers('example.test')) > 0, 'reads customers';
  assert jsonb_array_length(voucher_batch_export(b2)) = 2, 'exports';
  perform issue_voucher_batch(gen_random_uuid(), 'r', 'single_customer', null, c, null, pg_temp.offer(c), array['800000000003'], p_user_id => one, p_email => true);
  perform claim_voucher_emails(b2, now(), 1); perform voucher_batch_summaries(); perform set_signup_offer(null);
  perform adjust_voucher('800000000003', 'pause');
  reset role;
  raise notice 'voucher_admin: all checks passed';
end $$;

rollback;
