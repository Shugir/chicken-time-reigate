-- Staff notes and blocking are out of the customer's reach, the directory counts and finds correctly, and every
-- change is recorded. Checked against a real database. Rolls everything back.
--   docker exec -i supabase_db_chicken-time-reigate psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/customer_console.sql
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

create function pg_temp.new_user(p_name text) returns uuid language plpgsql as $$
declare u uuid := gen_random_uuid();
begin
  insert into auth.users (id, email, email_confirmed_at, created_at, raw_user_meta_data)
    values (u, u || '@example.test', now(), now(), jsonb_build_object('full_name', p_name, 'phone', '07700 900111'));
  return u;
end $$;

do $$
declare
  me uuid := pg_temp.new_user('Zebedee Quill'); other uuid := pg_temp.new_user('Someone Else');
  boss uuid := pg_temp.new_user('Boss'); top uuid; col text; r record; ref text; o uuid; a customer_admin_actions; n int;
begin
  -- 1. The customer --------------------------------------------------------------
  perform admin_update_customer(me, boss, 'boss@example.test', '{"internal_notes": "Rude on the phone", "is_suspended": true}', 'Chargeback');
  perform set_config('request.jwt.claims', json_build_object('sub', me, 'role', 'authenticated')::text, true);
  set local role authenticated;
  -- What the account page reads still works.
  assert (select full_name from profiles where id = me) = 'Zebedee Quill', 'own name';
  assert (select loyalty_points = 0 and lifetime_points_earned = 0 from profiles where id = me), 'own points';
  foreach col in array array['internal_notes', 'is_suspended', 'tier_is_manual', '*'] loop
    perform pg_temp.expect_error(format('select %s from profiles where id = %L', col, me), '42501');
  end loop;
  -- Nor by asking a question about them.
  perform pg_temp.expect_error('select id from profiles where is_suspended', '42501');
  perform pg_temp.expect_error('update profiles set full_name = ''x'' returning internal_notes', '42501');
  perform pg_temp.expect_error('update profiles set is_suspended = false', '42501');
  perform pg_temp.expect_error('update profiles set internal_notes = null', '42501');
  perform pg_temp.expect_error('update profiles set tier_is_manual = true', '42501');
  perform pg_temp.expect_error('update profiles set current_tier_id = null', '42501');
  perform pg_temp.expect_error('update profiles set loyalty_points = 5000', '42501');
  perform pg_temp.expect_error('select * from customer_admin_actions', '42501');
  perform pg_temp.expect_error('select * from admin_customer_directory()', '42501');
  perform pg_temp.expect_error(format('select ordering_suspended(%L, null)', me), '42501');
  perform pg_temp.expect_error(format('select admin_update_customer(%L, null, ''x'', ''{"is_suspended": false}'')', me), '42501');
  reset role;
  set local role anon;
  perform pg_temp.expect_error('select internal_notes from profiles', '42501');
  perform pg_temp.expect_error('select * from admin_customer_directory()', '42501');
  reset role;

  set local role service_role;
  -- 2. Blocking -------------------------------------------------------------------
  assert ordering_suspended(me, null), 'by account';
  assert ordering_suspended(null, ' ' || upper(me || '@example.test')), 'by guest email, any case';
  assert not ordering_suspended(other, other || '@example.test'), 'others may order';
  assert not ordering_suspended(null, null) and not ordering_suspended(null, ''), 'a guest may order';

  -- 3. The record -------------------------------------------------------------------
  select * into a from customer_admin_actions where customer_id = me;
  assert a.action = 'suspended' and a.actor_id = boss and a.detail ->> 'reason' = 'Chargeback', 'who and why';
  assert a.detail #>> '{changes,internal_notes,to}' = 'Rude on the phone' and a.detail #>> '{changes,is_suspended,from}' = 'false', 'before and after';
  perform admin_update_customer(me, boss, 'boss@example.test', '{"is_suspended": true}');
  select count(*) into n from customer_admin_actions where customer_id = me;
  assert n = 1, 'no change, no entry';
  perform admin_update_customer(me, boss, 'boss@example.test', '{"is_suspended": false}');
  assert not ordering_suspended(me, null), 'let back in';
  assert (select full_name = 'Zebedee Quill' and internal_notes = 'Rude on the phone' from profiles where id = me), 'the rest is kept';
  perform pg_temp.expect_error('update customer_admin_actions set action = ''x''', '42501');
  perform pg_temp.expect_error('delete from customer_admin_actions', '42501');
  perform pg_temp.expect_error(format('select admin_update_customer(%L, null, ''x'', ''{}'')', gen_random_uuid()), 'P0002');

  -- 4. A tier set by hand ---------------------------------------------------------------
  select id into top from loyalty_tiers order by threshold desc limit 1;
  perform admin_update_customer(me, boss, 'boss@example.test', jsonb_build_object('tier', top));
  perform adjust_loyalty(me, 10);
  assert (select current_tier_id = top and loyalty_points = 10 from profiles where id = me), 'an order keeps it';
  perform admin_update_customer(me, boss, 'boss@example.test', '{"tier": "auto"}');
  assert (select current_tier_id is distinct from top and not tier_is_manual from profiles where id = me), 'back to lifetime points';
  perform pg_temp.expect_error(format('select admin_update_customer(%L, null, ''x'', ''{"tier": "%s"}'')', me, gen_random_uuid()), '23503');

  -- 5. The directory -----------------------------------------------------------------------
  insert into orders (user_id, status, total_amount, refunded_amount, accepted_at, stripe_payment_intent_id, delivery_postcode, created_at) values
    (me, 'delivered', 10, 0, now(), 'pi_1', 'ZZ9 9ZZ', now() - interval '2 days'),
    (me, 'delivered', 20, 5, now(), 'pi_2', null, now() - interval '1 day'),
    (me, 'cancelled', 30, 30, now(), 'pi_3', null, now()),   -- charged, then given back
    (me, 'cancelled', 40, 0, null, 'pi_4', null, now()),  -- only ever held
    (me, 'pending', 50, 0, null, null, null, now());      -- never paid
  select * into r from admin_customer_directory(p_id => me);
  assert r.orders = 2 and r.spend_pence = 2500 and r.last_order_at < now() - interval '23 hours' and r.total = 1, 'orders and spend: ' || r;
  assert r.loyalty_points = 10 and r.marketing = 'not_opted_in' and r.active_vouchers = 0 and r.staff_role is null, 'the rest: ' || r;

  select id, short_ref into o, ref from orders where user_id = me and total_amount = 10;
  assert (select array_agg(id) from admin_customer_directory(p_text => 'zebedee q')) = array[me], 'by name';
  assert (select array_agg(id) from admin_customer_directory(p_text => me || '@EXAMPLE')) = array[me], 'by email';
  assert me in (select id from admin_customer_directory(p_phone => '7700900111', p_limit => 1000)), 'by phone';
  assert (select array_agg(id) from admin_customer_directory(p_postcode => 'ZZ99')) = array[me], 'by order postcode';
  assert me in (select id from admin_customer_directory(p_ref => ref)), 'by reference';
  assert (select array_agg(id) from admin_customer_directory(p_order_id => o)) = array[me], 'by order id';
  insert into customer_addresses (user_id, address_line1, city, postcode) values (other, '1 St', 'Town', 'ZY9 9ZZ');
  assert (select array_agg(id) from admin_customer_directory(p_postcode => 'ZY99ZZ')) = array[other], 'by saved postcode';
  assert not exists (select from admin_customer_directory(p_text => '%')), 'no wildcards';

  assert me in (select id from admin_customer_directory(p_orders => 'some', p_limit => 1000))
     and me not in (select id from admin_customer_directory(p_orders => 'vip', p_limit => 1000))
     and other in (select id from admin_customer_directory(p_orders => 'none', p_limit => 1000)), 'order filter';
  insert into orders (user_id, status, total_amount) select me, 'delivered', 1 from generate_series(1, 3);
  assert me in (select id from admin_customer_directory(p_orders => 'vip', p_limit => 1000)), 'five orders make a regular';
  insert into customer_marketing_preferences (user_id, marketing_email_opt_in, marketing_opt_in_source) values (me, true, 'signup')
    on conflict (user_id) do update set marketing_email_opt_in = true, marketing_unsubscribed_at = null;
  assert me in (select id from admin_customer_directory(p_marketing => 'opted_in', p_limit => 1000)), 'opted in';
  update customer_marketing_preferences set marketing_email_opt_in = false, marketing_unsubscribed_at = now() where user_id = me;
  assert me in (select id from admin_customer_directory(p_marketing => 'unsubscribed', p_limit => 1000))
     and me not in (select id from admin_customer_directory(p_marketing => 'opted_in', p_limit => 1000)), 'unsubscribing wins';
  perform admin_update_customer(me, boss, 'boss@example.test', '{"is_suspended": true}');
  assert (select array_agg(id) from admin_customer_directory(p_id => me, p_status => 'suspended')) = array[me]
     and not exists (select from admin_customer_directory(p_id => me, p_status => 'active')), 'status filter';
  assert me in (select id from admin_customer_directory(p_tier => (select current_tier_id from profiles where id = me), p_limit => 1000)), 'tier filter';

  -- Pages neither repeat nor drop anyone.
  select count(distinct id) into n from (
    select * from admin_customer_directory(p_limit => 2) union all select * from admin_customer_directory(p_limit => 1000, p_offset => 2)) x;
  assert n = (select count(*) from admin_customer_directory(p_limit => 1000)), 'paging';
  reset role;

  raise notice 'customer_console: all checks passed';
end $$;

rollback;
