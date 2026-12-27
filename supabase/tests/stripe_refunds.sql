-- Refunds reported by Stripe. Rolls everything back.
--   docker exec -i supabase_db_chicken-time-reigate psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/stripe_refunds.sql
begin;
do $$
declare
  o uuid; r refunds; a refunds; ord orders; fn regprocedure;
begin
  insert into orders (status, total_amount) values ('delivered', 23) returning id into o;

  -- A dashboard refund, delivered twice.
  r := record_stripe_refund(o, 're_t1', null, 1000, 'succeeded', null, 'Refunded in Stripe', null, 'Stripe dashboard', '2026-12-20T10:00:00Z');
  assert r.status = 'succeeded' and r.refund_type = 'custom' and r.created_at = '2026-12-20T10:00:00Z', r::text;
  a := record_stripe_refund(o, 're_t1', null, 1000, 'succeeded', null, 'Refunded in Stripe', null, 'Stripe dashboard', '2026-12-20T10:00:00Z');
  assert a.id = r.id, 'one row per Stripe refund';
  select * into ord from orders where id = o;
  assert ord.refunded_amount = 10 and ord.refund_status = 'partial', 'partial';

  -- The app cannot refund more than is left after it.
  begin
    perform claim_refund(o, 'key-over', 1301, 'custom', null, 'x', null, null, null);
    assert false, 'over-refund allowed';
  exception when raise_exception then assert sqlerrm like 'RF409%', sqlerrm;
  end;

  -- An app refund whose event arrives first: linked, and the app's own answer changes nothing.
  a := claim_refund(o, 'key-app', 1300, 'custom', null, 'Wrong item', null, null, 'm@x');
  r := record_stripe_refund(o, 're_t2', 'key-app', 1300, 'succeeded', null, 'Refunded in Stripe', null, 'Stripe dashboard', now());
  assert r.id = a.id and r.reason = 'Wrong item' and r.issued_by_email = 'm@x', 'linked to the claim';
  perform finalize_refund(a.id, 'succeeded', 're_t2', null);
  select * into ord from orders where id = o;
  assert ord.refunded_amount = 23 and ord.refund_status = 'full', 'parts make a full refund';
  assert (select count(*) from refunds where order_id = o) = 2, 'no duplicate';

  -- Failed is final, whichever path reports the older state.
  r := record_stripe_refund(o, 're_t2', 'key-app', 1300, 'failed', 'Stripe refund failed', 'x', null, 'x', now());
  assert r.status = 'failed', 'failed';
  r := record_stripe_refund(o, 're_t2', 'key-app', 1300, 'succeeded', null, 'x', null, 'x', now());
  assert r.status = 'failed' and r.error = 'Stripe refund failed', 'late event';
  r := finalize_refund(a.id, 'succeeded', 're_t2', null);
  assert r.status = 'failed', 'late app answer';
  select * into ord from orders where id = o;
  assert ord.refunded_amount = 10 and ord.refund_status = 'partial', 'the failed part is taken off';

  -- Failed seen first, and a refund of the whole order.
  insert into orders (status, total_amount) values ('delivered', 5) returning id into o;
  r := record_stripe_refund(o, 're_t3', null, 500, 'failed', 'e', 'x', null, 'x', now());
  select * into ord from orders where id = o;
  assert r.status = 'failed' and ord.refunded_amount = 0 and ord.refund_status is null, 'failed first';
  r := record_stripe_refund(o, 're_t4', null, 500, 'succeeded', null, 'x', null, 'x', now());
  assert r.refund_type = 'full', 'full';

  -- A claim the app marked failed without an answer from Stripe is corrected by Stripe.
  insert into orders (status, total_amount) values ('delivered', 5) returning id into o;
  a := claim_refund(o, 'key-lost', 500, 'full', null, 'x', null, null, null);
  perform finalize_refund(a.id, 'failed', null, 'no answer');
  r := record_stripe_refund(o, 're_t5', 'key-lost', 500, 'succeeded', null, 'x', null, 'x', now());
  assert r.id = a.id and r.status = 'succeeded' and r.error is null, 'corrected';

  begin
    perform record_stripe_refund(gen_random_uuid(), 're_t6', null, 1, 'succeeded', null, 'x', null, 'x', now());
    assert false, 'unknown order accepted';
  exception when raise_exception then assert sqlerrm like 'RF404%', sqlerrm;
  end;

  for fn in select oid::regprocedure from pg_proc where proname in ('record_stripe_refund', 'finalize_refund') loop
    assert not has_function_privilege('anon', fn, 'execute') and not has_function_privilege('authenticated', fn, 'execute'), fn::text;
    assert has_function_privilege('service_role', fn, 'execute'), fn::text;
  end loop;
end $$;
rollback;
