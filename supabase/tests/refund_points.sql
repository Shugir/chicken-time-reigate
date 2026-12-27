-- Points taken back by refunds. Rolls everything back.
--   docker exec -i supabase_db_chicken-time-reigate psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/refund_points.sql
begin;

-- A £23 order, £3 of it delivery, that earned 200 points, and a customer holding p_balance.
create function pg_temp.new_order(p_balance integer, p_earned boolean default true) returns uuid language plpgsql as $$
declare u uuid := gen_random_uuid(); o uuid;
begin
  insert into auth.users (id, email) values (u, u || '@example.com');
  insert into profiles (id, loyalty_points) values (u, p_balance) on conflict (id) do update set loyalty_points = p_balance;
  insert into orders (status, total_amount, delivery_fee, user_id) values ('delivered', 23, 3, u) returning id into o;
  if p_earned then insert into loyalty_transactions (user_id, order_id, points, type) values (u, o, 200, 'earn'); end if;
  return o;
end $$;
create function pg_temp.refund(o uuid, pence integer, kind text default 'custom', state text default 'succeeded') returns uuid language sql as $$
  insert into refunds (order_id, idempotency_key, amount_pence, refund_type, reason, status)
  values (o, gen_random_uuid()::text, pence, kind, 'test', state) returning id $$;
create function pg_temp.balance(o uuid) returns integer language sql as $$
  select loyalty_points from profiles where id = (select user_id from orders where id = o) $$;

do $$
declare o uuid; a uuid; b uuid; l loyalty_transactions;
begin
  -- A full refund takes every point, and tells the customer why.
  o := pg_temp.new_order(1000); a := pg_temp.refund(o, 2300, 'full');
  assert take_back_refund_points(o, a) = 200 and pg_temp.balance(o) = 800, 'full';
  select * into l from loyalty_transactions where id = a;
  assert l.points = -200 and l.type = 'admin_debit' and l.note = 'Order refunded' and l.order_id = o, l::text;
  -- Handled again: nothing more.
  assert take_back_refund_points(o, a) = 0 and pg_temp.balance(o) = 800, 'repeat';

  -- A share on a part refund, and no more than were earned in all.
  o := pg_temp.new_order(1000); a := pg_temp.refund(o, 500, 'items');
  assert take_back_refund_points(o, a) = 50, 'part';
  b := pg_temp.refund(o, 1800, 'full');
  assert take_back_refund_points(o, b) = 150 and pg_temp.balance(o) = 800, 'rest';

  -- Two refunds recorded before either's points are taken: the first takes both, the second none.
  o := pg_temp.new_order(1000); a := pg_temp.refund(o, 1000); b := pg_temp.refund(o, 1300);
  assert take_back_refund_points(o, a) = 200 and take_back_refund_points(o, b) = 0 and pg_temp.balance(o) = 800, 'together';

  -- The delivery fee earned no points.
  o := pg_temp.new_order(1000); a := pg_temp.refund(o, 300, 'delivery');
  assert take_back_refund_points(o, a) = 0, 'delivery';
  b := pg_temp.refund(o, 2000, 'full');
  assert take_back_refund_points(o, b) = 200, 'food after delivery';

  -- Refunds that are pending or failed take nothing.
  o := pg_temp.new_order(1000); a := pg_temp.refund(o, 2300, 'full', 'pending'); b := pg_temp.refund(o, 2300, 'full', 'failed');
  assert take_back_refund_points(o, a) = 0 and take_back_refund_points(o, b) = 0 and pg_temp.balance(o) = 1000, 'not succeeded';

  -- Only what is left when the points were already spent.
  o := pg_temp.new_order(60); a := pg_temp.refund(o, 2300, 'full');
  assert take_back_refund_points(o, a) = 60 and pg_temp.balance(o) = 0, 'spent';

  -- An order that earned nothing.
  o := pg_temp.new_order(1000, false); a := pg_temp.refund(o, 2300, 'full');
  assert take_back_refund_points(o, a) = 0 and pg_temp.balance(o) = 1000, 'earned nothing';
  assert not exists (select 1 from loyalty_transactions where id = a), 'no ledger row';

  assert not has_function_privilege('anon', 'take_back_refund_points(uuid,uuid)', 'execute')
     and not has_function_privilege('authenticated', 'take_back_refund_points(uuid,uuid)', 'execute')
     and has_function_privilege('service_role', 'take_back_refund_points(uuid,uuid)', 'execute'), 'grants';
end $$;
rollback;
