-- What a customer may write on their own profiles row, checked against a real database. Rolls everything back.
--   docker exec -i supabase_db_chicken-time-reigate psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/profiles_column_grants.sql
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

do $$
declare
  me uuid; other uuid; bare uuid; promo uuid; col text; p profiles; r jsonb;
  -- The statement supabase-js upsert() sends from the account page.
  save constant text := 'insert into profiles (id, full_name, phone, address) values (%L, ''New Name'', ''07700 900222'', ''1 High St'')
    on conflict (id) do update set id = excluded.id, full_name = excluded.full_name, phone = excluded.phone, address = excluded.address';
begin
  -- Sign-up still makes the profile.
  me := pg_temp.new_user('{"full_name": "Old Name", "phone": "07700 900111"}');
  other := pg_temp.new_user(); bare := pg_temp.new_user();
  select * into p from profiles where id = me;
  assert p.full_name = 'Old Name' and p.phone = '07700 900111' and p.loyalty_points = 0, 'sign-up';
  delete from profiles where id = bare;

  perform set_config('request.jwt.claims', json_build_object('sub', me, 'role', 'authenticated')::text, true);
  set local role authenticated;

  -- Editing contact details works, by upsert and by plain update.
  execute format(save, me);
  -- By name: staff-only columns are not theirs to read (customer_console.sql).
  select full_name, phone, address into p.full_name, p.phone, p.address from profiles where id = me;
  assert p.full_name = 'New Name' and p.phone = '07700 900222' and p.address = '1 High St', 'upsert';
  update profiles set phone = '07700 900333' where id = me;
  assert (select phone from profiles where id = me) = '07700 900333', 'update';

  -- Every other column is refused, whatever is added to the table later.
  for col in select attname from pg_attribute where attrelid = 'public.profiles'::regclass and attnum > 0 and not attisdropped
    and attname not in ('id', 'full_name', 'phone', 'address')
  loop
    perform pg_temp.expect_error(format('update profiles set %I = default where id = %L', col, me), '42501');
    perform pg_temp.expect_error(format('insert into profiles (id, %I) values (%L, default)', col, me), '42501');
  end loop;
  perform pg_temp.expect_error(format('update profiles set loyalty_points = 999999 where id = %L', me), '42501');
  perform pg_temp.expect_error(format('update profiles set full_name = ''x'', loyalty_points = 999999 where id = %L', me), '42501');
  perform pg_temp.expect_error(format('insert into profiles (id, loyalty_points) values (%L, 5) on conflict (id) do update set loyalty_points = 5', me), '42501');
  perform pg_temp.expect_error(format('delete from profiles where id = %L', me), '42501');

  -- The points functions run as their caller, so they are no way round it.
  perform pg_temp.expect_error(format('select adjust_loyalty(%L, 500)', me), '42501');
  perform pg_temp.expect_error(format('select redeem_loyalty_points(%L, 0)', me), '42501');

  -- Still nobody else's row.
  perform pg_temp.expect_error(format(save, other), '42501');
  perform pg_temp.expect_error(format('update profiles set id = %L where id = %L', gen_random_uuid(), me), '42501');
  update profiles set full_name = 'x' where id = other;
  assert not found, 'other row';
  reset role;

  -- A customer whose profile is missing can still save one, starting from nothing.
  perform set_config('request.jwt.claims', json_build_object('sub', bare, 'role', 'authenticated')::text, true);
  set local role authenticated;
  execute format(save, bare);
  assert (select loyalty_points = 0 and full_name = 'New Name' from profiles where id = bare), 'first save';
  reset role;

  set local role anon;
  perform pg_temp.expect_error('update profiles set full_name = ''x''', '42501');
  reset role;

  -- The server still earns, spends, and credits points.
  insert into promotions (code, promo_type, discount_type, discount_value, points_cost, is_active)
    values ('T-' || me, 'REWARD', 'percentage', 1, 40, true) returning id into promo;
  set local role service_role;
  perform adjust_loyalty(me, 100);
  assert (select loyalty_points = 100 and lifetime_points_earned = 100 from profiles where id = me), 'earn';
  r := redeem_reward(me, promo, null);
  assert (r ->> 'new_balance')::int = 60 and (select loyalty_points from profiles where id = me) = 60, 'spend';
  insert into profiles (id, loyalty_points) values (me, 75) on conflict (id) do update set id = excluded.id, loyalty_points = excluded.loyalty_points;
  assert (select loyalty_points from profiles where id = me) = 75, 'admin credit';
  update profiles set phone = '07700 900444' where id = me;
  reset role;

  raise notice 'profiles_column_grants: all checks passed';
end $$;

rollback;
