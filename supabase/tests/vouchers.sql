-- Voucher functions, checked against a real database. Rolls everything back.
--   docker exec -i supabase_db_chicken-time-reigate psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/vouchers.sql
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

create function pg_temp.new_order(p_user uuid default null, p_status order_status default 'pending') returns uuid language sql as $$
  insert into orders (user_id, status, total_amount) values (p_user, p_status, 20) returning id
$$;

create function pg_temp.new_voucher(p_code text, p_campaign uuid, p_user uuid default null, p_max int default 1) returns uuid language sql as $$
  insert into vouchers (code, campaign_id, assigned_user_id, max_uses, expires_at)
  values (p_code, p_campaign, p_user, p_max, now() + interval '7 days') returning id
$$;

create function pg_temp.hold(p_code text, p_order uuid, p_user uuid default null, p_phone text default null, p_addr text default null)
returns voucher_redemptions language sql as $$
  select * from reserve_voucher(p_code, p_order, p_user, 500, 2000, now() + interval '35 minutes', p_phone, p_addr)
$$;

create function pg_temp.counts(p_id uuid) returns text language sql as $$
  select uses_count || '/' || reserved_count || '/' || max_uses from vouchers where id = p_id
$$;

do $$
declare
  u1 uuid := gen_random_uuid(); u2 uuid := gen_random_uuid();
  c uuid; c_first uuid; v uuid; o1 uuid; o2 uuid; r voucher_redemptions; n int; fn regprocedure;
begin
  insert into auth.users (id, email) values (u1, u1 || '@example.test'), (u2, u2 || '@example.test');
  insert into voucher_campaigns (name, customer_title, offer_type, discount_pence)
    values ('t', '£5 off', 'fixed_cart', 500) returning id into c;
  insert into voucher_campaigns (name, customer_title, offer_type, discount_pence, first_order_only)
    values ('first', '£5 off', 'fixed_cart', 500, true) returning id into c_first;

  -- Reserve, retry, contention, commit, repeat commit, late failure, reinstate.
  v := pg_temp.new_voucher('000000000001', c); o1 := pg_temp.new_order(); o2 := pg_temp.new_order();
  r := pg_temp.hold('000000000001', o1);
  assert pg_temp.counts(v) = '0/1/1', 'reserve';
  assert (pg_temp.hold('000000000001', o1)).id = r.id and pg_temp.counts(v) = '0/1/1', 'reserve is idempotent';
  perform pg_temp.expect_error(format('select pg_temp.hold(%L, %L)', '000000000001', o2), 'VC006');
  perform commit_voucher(o1, 'pi_1'); perform commit_voucher(o1, 'pi_1');
  assert pg_temp.counts(v) = '1/0/1', 'commit is idempotent';
  perform release_voucher(o1);
  assert pg_temp.counts(v) = '1/0/1', 'late failure cannot undo a payment';
  perform reinstate_voucher(o1); perform reinstate_voucher(o1);
  assert pg_temp.counts(v) = '0/0/1', 'reinstate is idempotent';
  perform commit_voucher(o1);
  assert pg_temp.counts(v) = '0/0/1', 'replayed webhook cannot re-spend a reinstated voucher';

  -- Declined card: released and usable again.
  perform pg_temp.hold('000000000001', o2); perform release_voucher(o2); perform release_voucher(o2);
  assert pg_temp.counts(v) = '0/0/1', 'release is idempotent';

  -- A lapsed hold frees itself for the next customer; paying late is still recorded.
  o1 := pg_temp.new_order(); o2 := pg_temp.new_order();
  perform pg_temp.hold('000000000001', o1);
  update voucher_redemptions set reserved_until = now() - interval '1 minute' where order_id = o1;
  perform pg_temp.hold('000000000001', o2);
  assert pg_temp.counts(v) = '0/1/1', 'lapsed hold released';
  perform commit_voucher(o1);
  assert pg_temp.counts(v) = '1/1/2', 'late payment recorded beyond the limit';
  perform commit_voucher(o2);
  assert pg_temp.counts(v) = '2/0/2', 'second payment recorded';

  -- Full sweep.
  v := pg_temp.new_voucher('000000000002', c, null, 3); o1 := pg_temp.new_order();
  perform pg_temp.hold('000000000002', o1);
  update voucher_redemptions set reserved_until = now() - interval '1 minute' where order_id = o1;
  n := release_expired_voucher_reservations();
  assert n >= 1 and pg_temp.counts(v) = '0/0/3', 'sweep';
  assert commit_voucher(gen_random_uuid()) is null, 'order without a voucher';

  -- A voucher that is not stackable has the order to itself. Stacking: voucher_stacking.sql.
  insert into voucher_campaigns (name, customer_title, offer_type, discount_pence, stackable)
    values ('alone', '£5 off', 'fixed_cart', 500, false) returning id into v;
  o1 := pg_temp.new_order(); perform pg_temp.new_voucher('000000000003', v);
  perform pg_temp.hold('000000000002', o1);
  perform pg_temp.expect_error(format('select pg_temp.hold(%L, %L)', '000000000003', o1), 'VC008');

  -- Ownership, status, dates.
  perform pg_temp.new_voucher('000000000004', c, u1);
  o1 := pg_temp.new_order(u2);
  perform pg_temp.expect_error(format('select pg_temp.hold(%L, %L, %L)', '000000000004', o1, u2), 'VC005');
  perform pg_temp.expect_error(format('select pg_temp.hold(%L, %L)', '000000000004', o1), 'VC005');
  perform pg_temp.expect_error(format('select pg_temp.hold(%L, %L)', '999999999999', o1), 'VC001');
  update vouchers set status = 'paused' where code = '000000000003';
  perform pg_temp.expect_error(format('select pg_temp.hold(%L, %L)', '000000000003', o1), 'VC002');
  update vouchers set status = 'active', valid_from = now() + interval '1 day' where code = '000000000003';
  perform pg_temp.expect_error(format('select pg_temp.hold(%L, %L)', '000000000003', o1), 'VC003');
  update vouchers set valid_from = now() - interval '2 days', expires_at = now() - interval '1 day' where code = '000000000003';
  perform pg_temp.expect_error(format('select pg_temp.hold(%L, %L)', '000000000003', o1), 'VC004');

  -- Claiming a paper code.
  v := pg_temp.new_voucher('000000000005', c);
  perform claim_voucher('000000000005', u1); perform claim_voucher('000000000005', u1);
  assert (select assigned_user_id = u1 and claimed_at is not null from vouchers where id = v), 'claimed';
  perform pg_temp.expect_error(format('select claim_voucher(%L, %L)', '000000000005', u2), 'VC009');

  -- First order: one per phone, two per household, none after a paid order.
  for n in 10..15 loop perform pg_temp.new_voucher('0000000000' || n, c_first); end loop;
  perform pg_temp.hold('000000000010', pg_temp.new_order(), null, '+441', 'A|1');
  perform pg_temp.expect_error(format('select pg_temp.hold(%L, %L, null, %L, %L)', '000000000011', pg_temp.new_order(), '+441', 'B|1'), 'VC007');
  perform pg_temp.hold('000000000011', pg_temp.new_order(), null, '+442', 'A|1');
  perform pg_temp.expect_error(format('select pg_temp.hold(%L, %L, null, %L, %L)', '000000000012', pg_temp.new_order(), '+443', 'A|1'), 'VC007');
  update vouchers set skip_first_order_check = true where code = '000000000012';
  perform pg_temp.hold('000000000012', pg_temp.new_order(), null, '+443', 'A|1');
  perform pg_temp.new_order(u2, 'cancelled');
  perform pg_temp.hold('000000000013', pg_temp.new_order(u2), u2);
  perform pg_temp.new_order(u1, 'delivered');
  perform pg_temp.expect_error(format('select pg_temp.hold(%L, %L, %L)', '000000000014', pg_temp.new_order(u1), u1), 'VC007');

  -- Schema rules.
  insert into voucher_campaigns (name, customer_title, offer_type, discount_pence, is_signup_offer, is_active)
    values ('old', 'x', 'fixed_cart', 1, true, false), ('older', 'x', 'fixed_cart', 1, true, false);
  update voucher_campaigns set is_active = false where is_signup_offer;
  insert into voucher_campaigns (name, customer_title, offer_type, discount_pence, is_signup_offer) values ('s1', 'x', 'fixed_cart', 1, true);
  perform pg_temp.expect_error($q$insert into voucher_campaigns (name, customer_title, offer_type, discount_pence, is_signup_offer) values ('s2', 'x', 'fixed_cart', 1, true)$q$, '23505');
  perform pg_temp.expect_error($q$insert into voucher_campaigns (name, customer_title, offer_type) values ('bad', 'x', 'percent_cart')$q$, '23514');

  -- API roles can run none of these functions.
  for fn in select p.oid::regprocedure from pg_proc p where pronamespace = 'public'::regnamespace
      and proname in ('release_expired_voucher_reservations', 'reserve_voucher', 'commit_voucher', 'release_voucher', 'reinstate_voucher', 'claim_voucher') loop
    assert not has_function_privilege('anon', fn, 'execute') and not has_function_privilege('authenticated', fn, 'execute'), fn::text;
    assert has_function_privilege('service_role', fn, 'execute'), fn::text;
  end loop;

  -- RLS: u1 sees their own two vouchers and cannot edit them or read anything else.
  perform set_config('request.jwt.claims', json_build_object('sub', u1, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from vouchers;
  assert n = 2, 'own vouchers only, saw ' || n;
  perform pg_temp.expect_error('update vouchers set max_uses = 99', '42501');
  perform pg_temp.expect_error('select 1 from voucher_redemptions', '42501');
  perform pg_temp.expect_error('select 1 from voucher_campaigns', '42501');
  reset role;
  set local role anon;
  perform pg_temp.expect_error('select 1 from vouchers', '42501');
  reset role;

  raise notice 'vouchers: all checks passed';
end $$;

rollback;
