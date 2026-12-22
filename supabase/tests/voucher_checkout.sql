-- Phase 2 database checks. Rolls everything back.
--   docker exec -i supabase_db_chicken-time-reigate psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/voucher_checkout.sql
begin;
do $$
declare
  c uuid; v uuid; o uuid; a uuid; n int; fn regprocedure;
  counts text := 'select uses_count || ''/'' || reserved_count from vouchers where id = $1'; got text;
begin
  -- Limiter: five wrong codes, then blocked, per key and across keys.
  for n in 1..5 loop assert begin_voucher_attempt(array['ip:t1', 'user:t1']) is not null, 'attempt ' || n; end loop;
  assert begin_voucher_attempt(array['ip:t1']) is null, 'blocked by address';
  assert begin_voucher_attempt(array['ip:t2', 'user:t1']) is null, 'blocked by account from a new address';
  assert (select count(*) from voucher_attempts where attempt_key = 'ip:t2') = 0, 'a blocked call adds nothing';
  a := begin_voucher_attempt(array['ip:t3']);
  perform clear_voucher_attempt(a);
  assert (select count(*) from voucher_attempts where attempt_key = 'ip:t3') = 0, 'cleared';
  update voucher_attempts set created_at = now() - interval '11 minutes' where attempt_key = 'ip:t1';
  assert begin_voucher_attempt(array['ip:t1']) is not null, 'window passes';

  -- Reinstating while the payment report is still in flight: the late commit spends nothing.
  insert into voucher_campaigns (name, customer_title, offer_type, discount_pence) values ('t', 't', 'fixed_cart', 1) returning id into c;
  insert into vouchers (code, campaign_id, expires_at) values ('000000000001', c, now() + interval '1 day') returning id into v;
  insert into orders (status, total_amount) values ('pending', 1) returning id into o;
  perform reserve_voucher('000000000001', o, null, 1, 1, now() + interval '35 minutes');
  perform reinstate_voucher(o); perform reinstate_voucher(o); perform commit_voucher(o, 'pi');
  execute counts into got using v;
  assert got = '0/0', 'reinstated hold stays unspent, got ' || got;

  -- Reinstating a payment, and a hold that was already released.
  insert into orders (status, total_amount) values ('pending', 1) returning id into o;
  perform reserve_voucher('000000000001', o, null, 1, 1, now() + interval '35 minutes');
  perform commit_voucher(o, 'pi'); perform reinstate_voucher(o);
  execute counts into got using v; assert got = '0/0', 'reinstated payment, got ' || got;
  insert into orders (status, total_amount) values ('pending', 1) returning id into o;
  perform reserve_voucher('000000000001', o, null, 1, 1, now() + interval '35 minutes');
  perform release_voucher(o); perform reinstate_voucher(o);
  execute counts into got using v; assert got = '0/0', 'released then reinstated, got ' || got;

  for fn in select oid::regprocedure from pg_proc where pronamespace = 'public'::regnamespace
      and proname in ('begin_voucher_attempt', 'clear_voucher_attempt', 'reinstate_voucher') loop
    assert not has_function_privilege('anon', fn, 'execute') and not has_function_privilege('authenticated', fn, 'execute'), fn::text;
    assert has_function_privilege('service_role', fn, 'execute'), fn::text;
  end loop;
  assert not has_table_privilege('anon', 'voucher_attempts', 'select') and not has_table_privilege('authenticated', 'voucher_attempts', 'select'), 'table closed';
  raise notice 'voucher checkout: all checks passed';
end $$;
rollback;
