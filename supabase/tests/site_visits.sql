-- Visitor counts are right, limited, forget their salt, and are out of the browser's reach; order figures follow
-- the paid-sale rule. Checked against a real database. Rolls everything back.
--   docker exec -i supabase_db_chicken-time-reigate psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/site_visits.sql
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
create function pg_temp.h(p text) returns text language sql as $$ select encode(sha256(convert_to(p, 'UTF8')), 'hex') $$;

do $$
declare
  today date := (now() at time zone 'Europe/London')::date; r text; t text; s record; j jsonb; b record;
begin
  delete from site_visitors; delete from site_page_views; delete from site_visit_salts;

  -- 1. Out of reach -------------------------------------------------------------------
  foreach r in array array['anon', 'authenticated'] loop
    perform set_config('role', r, true);
    foreach t in array array['site_visitors', 'site_page_views', 'site_visit_salts'] loop
      perform pg_temp.expect_error('select * from ' || t, '42501');
    end loop;
    perform pg_temp.expect_error('insert into site_page_views (day, path) values (current_date, ''/'')', '42501');
    perform pg_temp.expect_error($q$select record_page_view(repeat('a', 64), repeat('b', 64), '/')$q$, '42501');
    perform pg_temp.expect_error('select site_traffic(current_date, current_date)', '42501');
    perform pg_temp.expect_error('select * from marketing_order_stats(now(), now())', '42501');
    perform set_config('role', 'postgres', true);
  end loop;

  -- 2. Counting, as the server ---------------------------------------------------------
  insert into site_visit_salts (day) values (today - 1);
  insert into site_visitors (day, visitor, network) values (today - 401, 'x', 'x');
  set local role service_role;
  perform record_page_view(pg_temp.h('a'), pg_temp.h('net'), '/');
  perform record_page_view(pg_temp.h('a'), pg_temp.h('net'), '/order');
  perform record_page_view(pg_temp.h('b'), pg_temp.h('net'), '/order');
  -- Only hashes and a plain page name get in.
  perform pg_temp.expect_error($q$select record_page_view('81.2.69.142', repeat('b', 64), '/')$q$, '22023');
  perform pg_temp.expect_error($q$select record_page_view(repeat('a', 64), repeat('b', 64), '/track?id=1')$q$, '22023');
  perform pg_temp.expect_error($q$select record_page_view(repeat('a', 64), repeat('b', 64), null)$q$, '22023');
  reset role;
  assert (select count(*) = 1 and min(day) = today from site_visit_salts), 'yesterday''s salt is forgotten';
  assert not exists (select 1 from site_visitors where day < today), 'old counts are deleted';
  assert not exists (select 1 from site_visitors where encode(visitor, 'hex') in (pg_temp.h('a'), pg_temp.h('b'))), 'hashed again with the salt';

  update site_visitors set last_seen = now() - interval '31 minutes' where views = 2;
  perform record_page_view(pg_temp.h('a'), pg_temp.h('net'), '/order');
  j := site_traffic(today, today);
  assert j->'days'->0 = jsonb_build_object('day', today, 'visitors', 2, 'sessions', 3, 'views', 4), j::text;
  assert j->'pages' = '[{"path": "/order", "views": 3}, {"path": "/", "views": 1}]', j::text;
  assert (j->>'since') is not null, 'since';

  -- 3. Limits --------------------------------------------------------------------------
  update site_visitors set views = 500 where views = 3;
  perform record_page_view(pg_temp.h('a'), pg_temp.h('net'), '/');
  assert (select max(views) = 500 from site_visitors), 'views per visitor';
  for i in 1..210 loop perform record_page_view(pg_temp.h('n' || i), pg_temp.h('net'), '/'); end loop;
  assert (select count(*) = 200 from site_visitors), 'visitors per network';
  perform record_page_view(pg_temp.h('z'), pg_temp.h('other'), '/');
  assert (select count(*) = 201 from site_visitors), 'another network still counts';

  -- 4. Orders: far in the future, so local rows cannot interfere ---------------------------
  insert into orders (status, total_amount, customer_email, customer_phone, created_at, stripe_payment_intent_id, accepted_at) values
    ('delivered', 10,    'Old@example.test ', null, '2090-01-01', 'pi', null),
    ('delivered', 20.50, 'old@example.test',  null, '2090-02-01', 'pi', null),
    ('preparing', 5,     'new@example.test',  null, '2090-02-02', 'pi', null),
    ('cancelled', 7,     null, '07700 900999',      '2090-02-02', 'pi', '2090-02-02'),
    ('cancelled', 99,    'no@example.test',   null, '2090-02-02', 'pi', null),
    ('pending',   99,    'no@example.test',   null, '2090-02-02', null, null),
    ('pending_approval', 99, 'no@example.test', null, '2090-02-02', 'pi', null),
    ('delivered', 99,    'later@example.test', null, '2090-03-01', 'pi', null);
  insert into refunds (order_id, idempotency_key, amount_pence, refund_type, reason, status, created_at)
    select id, 'sv1', 300, 'custom', 'x', 'succeeded', '2090-02-03'::timestamptz from orders where created_at = '2090-02-01'
    union all select id, 'sv2', 400, 'custom', 'x', 'failed', '2090-02-03' from orders where created_at = '2090-02-01';
  select * into b from marketing_order_stats('2090-02-01', '2090-03-01');
  assert b.orders = 3 and b.gross_pence = 3250 and b.refunds_pence = 300, b::text;
  assert b.new_customers = 2 and b.returning_customers = 1, b::text;
end $$;

select 'site_visits ok' as result;
rollback;
