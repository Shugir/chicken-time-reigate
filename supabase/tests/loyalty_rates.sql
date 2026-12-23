-- loyalty_rates and what redeem_reward charges, checked against a real database. Rolls everything back.
--   docker exec -i supabase_db_chicken-time-reigate psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/loyalty_rates.sql
begin;

create function pg_temp.expect_error(p_sql text, p_state text) returns void language plpgsql as $$
begin
  execute p_sql;
  raise exception 'should have failed: %', p_sql;
exception when others then
  if sqlstate <> p_state then raise; end if;
end $$;

do $$
declare
  me uuid := gen_random_uuid(); off5 uuid; off250 uuid; pct uuid; r jsonb; v_role text; n int;
begin
  insert into auth.users (id, email) values (me, me || '@example.test');
  insert into promotions (code, promo_type, discount_type, discount_value, points_cost) values
    ('A-' || me, 'REWARD', 'flat', 5, 40) returning id into off5;
  insert into promotions (code, promo_type, discount_type, discount_value, points_cost) values
    ('B-' || me, 'REWARD', 'flat', 2.5, null) returning id into off250;
  insert into promotions (code, promo_type, discount_type, discount_value, points_cost) values
    ('C-' || me, 'REWARD', 'percentage', 10, 40) returning id into pct;
  assert (select count(*) from loyalty_rates) >= 1, 'starting row';

  set local role service_role;
  perform adjust_loyalty(me, 1000);
  insert into loyalty_rates (points_per_pound_earned, points_per_pound_spent, updated_by) values (10, 100, 'a@example.test');
  r := redeem_reward(me, off5, null);
  assert (r ->> 'points_spent')::int = 500 and (r ->> 'new_balance')::int = 500, 'money off costs value x rate';

  -- The newest row wins, and half points round up: 2.50 x 3 = 7.5.
  insert into loyalty_rates (points_per_pound_earned, points_per_pound_spent, updated_by) values (10, 3, 'b@example.test');
  r := redeem_reward(me, off250, null);
  assert (r ->> 'points_spent')::int = 8 and (r ->> 'new_balance')::int = 492, 'new rate';
  assert (select array_agg(points order by points) from loyalty_transactions where user_id = me and type = 'reward_redeem') = array[-500, -8], 'earlier redemption unchanged';
  r := redeem_reward(me, pct, null);
  assert (r ->> 'points_spent')::int = 40, 'other rewards keep their own cost';

  -- Too dear at a higher rate.
  delete from unlocked_rewards where user_id = me and promotion_id = off5;
  insert into loyalty_rates (points_per_pound_earned, points_per_pound_spent) values (10, 10000);
  perform pg_temp.expect_error(format('select redeem_reward(%L, %L, null)', me, off5), 'LY006');

  -- Who changed what, and when, is kept: the server can add rows but not rewrite them.
  assert (select updated_by = 'b@example.test' and updated_at is not null from loyalty_rates where points_per_pound_spent = 3 order by id desc limit 1), 'audit';
  perform pg_temp.expect_error('update loyalty_rates set updated_by = ''x''', '42501');
  perform pg_temp.expect_error('delete from loyalty_rates', '42501');
  foreach n in array array[0, -1, 10001] loop
    perform pg_temp.expect_error(format('insert into loyalty_rates (points_per_pound_earned, points_per_pound_spent) values (%s, 100)', n), '23514');
    perform pg_temp.expect_error(format('insert into loyalty_rates (points_per_pound_earned, points_per_pound_spent) values (10, %s)', n), '23514');
  end loop;
  perform pg_temp.expect_error('insert into loyalty_rates (points_per_pound_earned, points_per_pound_spent) values (null, 100)', '23502');
  reset role;

  -- Customers and visitors reach none of it.
  foreach v_role in array array['anon', 'authenticated'] loop
    execute format('set local role %I', v_role);
    perform pg_temp.expect_error('select * from loyalty_rates', '42501');
    perform pg_temp.expect_error('insert into loyalty_rates (points_per_pound_earned, points_per_pound_spent) values (1, 1)', '42501');
    reset role;
  end loop;
end $$;

select 'loyalty_rates: ok' as result;
rollback;
