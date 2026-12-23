-- Customers and staff read orders and unlocked rewards but only the server writes them, checked against a real
-- database. Rolls everything back.
--   docker exec -i supabase_db_chicken-time-reigate psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/customer_order_reward_writes.sql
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

create function pg_temp.new_user() returns uuid language plpgsql as $$
declare u uuid := gen_random_uuid();
begin
  insert into auth.users (id, email, email_confirmed_at) values (u, u || '@example.test', now());
  return u;
end $$;

-- Every write to the three tables is refused, on every column, whatever is added to them later.
create function pg_temp.expect_no_writes(p_uid uuid, p_order uuid, p_promo uuid) returns void language plpgsql as $$
declare t text; col text;
begin
  foreach t in array array['orders', 'order_items', 'unlocked_rewards'] loop
    for col in select attname from pg_attribute where attrelid = ('public.' || t)::regclass and attnum > 0
      and not attisdropped and attgenerated = ''
    loop
      perform pg_temp.expect_error(format('update %I set %I = default', t, col), '42501');
      perform pg_temp.expect_error(format('insert into %I (%I) values (default)', t, col), '42501');
    end loop;
    perform pg_temp.expect_error(format('delete from %I', t), '42501');
    perform pg_temp.expect_error(format('truncate %I cascade', t), '42501');
  end loop;

  perform pg_temp.expect_error(format('update orders set total_amount = 0.01 where id = %L', p_order), '42501');
  perform pg_temp.expect_error(format('update orders set status = ''ready'' where id = %L', p_order), '42501');
  perform pg_temp.expect_error(format('insert into orders (user_id, total_amount, status) values (%L, 1, ''pending_approval'')', p_uid), '42501');
  perform pg_temp.expect_error(format('insert into order_items (order_id, item_name, quantity, unit_price) values (%L, ''Free'', 1, 0)', p_order), '42501');
  perform pg_temp.expect_error(format('insert into unlocked_rewards (user_id, promotion_id) values (%L, %L)', p_uid, p_promo), '42501');
  perform pg_temp.expect_error(format('insert into unlocked_rewards (user_id, promotion_id) values (%L, %L)
    on conflict (user_id, promotion_id) do update set used_at = null', p_uid, p_promo), '42501');
end $$;

do $$
declare
  me uuid; other uuid; staff uuid; promo uuid; promo2 uuid; mine uuid; theirs uuid; r jsonb;
begin
  me := pg_temp.new_user(); other := pg_temp.new_user(); staff := pg_temp.new_user();
  insert into staff_permissions (user_id, email, role) values (staff, staff || '@example.test', 'staff');
  insert into promotions (code, promo_type, discount_type, discount_value, points_cost, is_active)
    values ('T1-' || me, 'REWARD', 'percentage', 1, 40, true) returning id into promo;
  insert into promotions (code, promo_type, discount_type, discount_value, points_cost, is_active)
    values ('T2-' || me, 'REWARD', 'percentage', 1, 40, true) returning id into promo2;

  -- The server takes orders and redeems a reward, charging for it once.
  set local role service_role;
  insert into orders (user_id, total_amount, status) values (me, 20, 'preparing') returning id into mine;
  insert into orders (user_id, total_amount, status) values (other, 30, 'pending') returning id into theirs;
  insert into order_items (order_id, item_name, quantity, unit_price) values (mine, 'Burger', 1, 20), (theirs, 'Wings', 1, 30);
  perform adjust_loyalty(me, 100);
  r := redeem_reward(me, promo, mine);
  assert (r ->> 'points_spent')::int = 40 and (r ->> 'new_balance')::int = 60, 'redeem';
  perform pg_temp.expect_error(format('select redeem_reward(%L, %L, null)', me, promo), 'LY007');
  reset role;

  -- A customer reads their own rows and nobody else's, and writes nothing.
  perform set_config('request.jwt.claims', json_build_object('sub', me, 'role', 'authenticated')::text, true);
  set local role authenticated;
  assert (select array_agg(id) from orders) = array[mine], 'own orders';
  assert (select array_agg(item_name) from order_items) = array['Burger'], 'own lines';
  assert (select array_agg(promotion_id) from unlocked_rewards where used_at is not null) = array[promo], 'own rewards';
  perform pg_temp.expect_no_writes(me, mine, promo2);
  -- redeem_reward runs as its caller, so it is no way round it.
  begin
    perform redeem_reward(me, promo2, null);
    raise exception using errcode = 'P0001', message = 'customer redeemed directly';
  exception when sqlstate 'LY001' or insufficient_privilege then null;
  end;
  reset role;

  perform set_config('request.jwt.claims', json_build_object('sub', other, 'role', 'authenticated')::text, true);
  set local role authenticated;
  assert (select array_agg(id) from orders) = array[theirs] and not exists (select 1 from unlocked_rewards), 'other customer';
  reset role;

  -- Staff still see orders in the kitchen, which realtime relies on. Their changes go through the server.
  perform set_config('request.jwt.claims', json_build_object('sub', staff, 'role', 'authenticated', 'email', staff || '@example.test')::text, true);
  set local role authenticated;
  assert exists (select 1 from orders where id = mine) and not exists (select 1 from orders where id = theirs), 'kitchen orders';
  assert exists (select 1 from order_items where order_id = mine), 'kitchen lines';
  perform pg_temp.expect_no_writes(staff, mine, promo2);
  reset role;

  perform set_config('request.jwt.claims', '{"role": "anon"}', true);
  set local role anon;
  assert not exists (select 1 from orders) and not exists (select 1 from order_items) and not exists (select 1 from unlocked_rewards), 'signed out';
  perform pg_temp.expect_no_writes(me, mine, promo2);
  reset role;

  -- Nothing above changed the customer's order, points or rewards.
  assert (select total_amount = 20 and status = 'preparing' from orders where id = mine), 'order untouched';
  assert (select loyalty_points from profiles where id = me) = 60, 'points untouched';
  assert (select count(*) from unlocked_rewards where user_id = me) = 1, 'rewards untouched';

  -- The server still updates orders, honours a reward already paid for, and deletes an abandoned order.
  set local role service_role;
  update orders set status = 'ready' where id = mine;
  assert found, 'server update';
  insert into unlocked_rewards (user_id, promotion_id) values (me, promo2);
  r := redeem_reward(me, promo2, mine);
  assert (r ->> 'points_spent')::int = 0 and (r ->> 'new_balance')::int = 60, 'already paid for';
  delete from orders where id = theirs;
  assert not exists (select 1 from order_items where order_id = theirs), 'server delete';
  -- Closing an account: what /api/account/close does before the user is deleted.
  update orders set customer_name = null, user_id = null where user_id = me;
  reset role;
  delete from auth.users where id = me;
  assert not exists (select 1 from unlocked_rewards where user_id = me) and exists (select 1 from orders where id = mine), 'account closed';

  assert exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'orders'), 'realtime';

  raise notice 'customer_order_reward_writes: all checks passed';
end $$;

rollback;
