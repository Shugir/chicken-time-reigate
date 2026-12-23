-- Booklets, print data and analytics, checked against a real database. Rolls everything back.
--   docker exec -i supabase_db_chicken-time-reigate psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/voucher_booklets.sql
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
  insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values (u, u || '@example.test', now(), jsonb_build_object('full_name', p_name));
  return u;
end $$;

create function pg_temp.codes(p_n int) returns text[] language sql as $$
  select array_agg(lpad((900000000000 + (random() * 9e10)::bigint + n)::text, 12, '0')) from generate_series(1, p_n) n
$$;

create function pg_temp.slot(p_campaign uuid, p_label text, p_start int) returns jsonb language sql as $$
  select jsonb_build_object('campaign_id', p_campaign, 'label', p_label, 'start_offset_days', p_start, 'duration_days', 7)
$$;
create function pg_temp.offer(p_campaign uuid, p_label text default null, p_start int default 0) returns jsonb language sql as $$
  select jsonb_build_object('campaign_id', p_campaign, 'slot_label', p_label,
    'valid_from', now() + p_start * interval '1 day', 'expires_at', now() + (p_start + 7) * interval '1 day')
$$;

-- An order that used one code (or none), placed p_ago before now.
create function pg_temp.sale(p_code text, p_total numeric, p_discount int, p_status order_status, p_ago interval default '1 hour', p_refund numeric default 0, p_state voucher_redemption_state default 'redeemed')
returns uuid language plpgsql as $$
declare o uuid;
begin
  insert into orders (status, total_amount, created_at, refunded_amount) values (p_status, p_total, now() - p_ago, p_refund) returning id into o;
  if p_code is not null then
    insert into voucher_redemptions (voucher_id, order_id, state, discount_pence, order_subtotal_pence, reserved_until)
      select id, o, p_state, p_discount, 2000, now() from vouchers where code = p_code;
  end if;
  return o;
end $$;

create function pg_temp.channel(p jsonb, p_name text) returns jsonb language sql as $$
  select c - 'channel' from jsonb_array_elements(p->'channels') c where c->>'channel' = p_name
$$;

do $$
declare
  jane uuid := pg_temp.new_user('Jane Smith'); omar uuid := pg_temp.new_user('Omar Ali');
  c1 uuid; c2 uuid; off uuid; k uuid; b uuid; b2 uuid; b3 uuid; j jsonb; n bigint; before jsonb; fn regprocedure;
  meta jsonb := '{"title": "Winter booklet", "subtitle": null, "headline_savings_text": "WORTH £8", "theme_key": "brand_red", "footer_terms": "T", "is_active": true}';
begin
  insert into voucher_campaigns (name, customer_title, offer_type, discount_pence) values ('five', '£5 off', 'fixed_cart', 500) returning id into c1;
  insert into voucher_campaigns (name, customer_title, offer_type, discount_pence) values ('three', '£3 off', 'fixed_cart', 300) returning id into c2;
  insert into voucher_campaigns (name, customer_title, offer_type, discount_pence, is_active) values ('off', '£1 off', 'fixed_cart', 100, false) returning id into off;

  -- Saving: 2 to 4 slots, whole or not at all.
  perform pg_temp.expect_error(format('select save_voucher_booklet(null, %L, %L)', meta, jsonb_build_array(pg_temp.slot(c1, null, 0))), 'VA007');
  perform pg_temp.expect_error(format('select save_voucher_booklet(null, %L, %L)', meta, (select jsonb_agg(pg_temp.slot(c1, null, x)) from generate_series(1, 5) x)), 'VA007');
  select count(*) into n from voucher_booklets;
  perform pg_temp.expect_error(format('select save_voucher_booklet(null, %L, %L)', meta, jsonb_build_array(pg_temp.slot(c1, null, 0), pg_temp.slot(gen_random_uuid(), null, 0))), '23503');
  assert (select count(*) from voucher_booklets) = n, 'a refused booklet leaves nothing behind';
  k := save_voucher_booklet(null, meta, jsonb_build_array(pg_temp.slot(c1, 'WEEK 1', 0), pg_temp.slot(c2, 'WEEK 2', 7), pg_temp.slot(c1, null, 14)));
  assert (select array_agg(coalesce(label, '-') order by slot_order) from voucher_booklet_slots where booklet_id = k) = array['WEEK 1', 'WEEK 2', '-'], 'slots in order';
  assert save_voucher_booklet(k, meta || '{"title": "Edited"}', jsonb_build_array(pg_temp.slot(c2, 'A', 0), pg_temp.slot(c1, 'B', 7))) = k, 'edited';
  assert (select title from voucher_booklets where id = k) = 'Edited' and (select count(*) from voucher_booklet_slots where booklet_id = k) = 2, 'slots replaced';
  assert save_voucher_booklet(gen_random_uuid(), meta, jsonb_build_array(pg_temp.slot(c2, 'A', 0), pg_temp.slot(c1, 'B', 7))) is null, 'unknown booklet';
  perform pg_temp.expect_error(format('delete from voucher_campaigns where id = %L', c2), '23503');

  -- Issuing: one code per slot, one group per person, the slot remembered.
  b := gen_random_uuid();
  perform issue_voucher_batch(b, 'paper', 'anonymous_print', null, null, k, jsonb_build_array(pg_temp.offer(c1, 'WEEK 1'), pg_temp.offer(c2, 'WEEK 2', 7)), pg_temp.codes(6), p_quantity => 3);
  assert (select total_codes from voucher_batches where id = b) = 6, 'two codes for each of three booklets';
  assert (select count(distinct booklet_group_id) = 3 and count(distinct code) = 6 from vouchers where batch_id = b), 'a group each';
  assert not exists (select 1 from vouchers where batch_id = b group by booklet_group_id
    having array_agg(slot_order || slot_label order by slot_order) <> array['1WEEK 1', '2WEEK 2'] or count(distinct valid_from) <> 2), 'slots kept, windows staggered';

  b2 := gen_random_uuid();
  perform set_marketing_opt_in(jane, true, 'admin');
  perform issue_voucher_batch(b2, 'jane', 'single_customer', null, null, k, jsonb_build_array(pg_temp.offer(c1), pg_temp.offer(c2)), pg_temp.codes(2), p_user_id => jane, p_email => true);
  assert (select count(*) from voucher_email_logs where batch_id = b2 and booklet_group_id is not null) = 1, 'one email for the whole booklet';
  perform set_marketing_opt_in(omar, false, 'unsubscribe_link');
  perform pg_temp.expect_error(format('select issue_voucher_batch(gen_random_uuid(), ''x'', ''single_customer'', null, null, %L, %L, pg_temp.codes(2), p_user_id => %L, p_email => true)',
    k, jsonb_build_array(pg_temp.offer(c1), pg_temp.offer(c2)), omar), 'VA005');

  -- A single campaign is as before: no group, no slot.
  b3 := gen_random_uuid();
  perform issue_voucher_batch(b3, 'single', 'anonymous_print', null, c1, null, jsonb_build_array(pg_temp.offer(c1)), pg_temp.codes(4), p_quantity => 4);
  assert not exists (select 1 from vouchers where batch_id = b3 and (booklet_group_id is not null or slot_order is not null)), 'no slot';

  perform pg_temp.expect_error(format('select issue_voucher_batch(gen_random_uuid(), ''x'', ''anonymous_print'', null, null, %L, %L, pg_temp.codes(2), p_quantity => 1)',
    k, jsonb_build_array(pg_temp.offer(c1), pg_temp.offer(off))), 'VA004');
  update voucher_booklets set is_active = false where id = k;
  perform pg_temp.expect_error(format('select issue_voucher_batch(gen_random_uuid(), ''x'', ''anonymous_print'', null, null, %L, %L, pg_temp.codes(2), p_quantity => 1)',
    k, jsonb_build_array(pg_temp.offer(c1), pg_temp.offer(c2))), 'VA006');
  assert (select booklet_id = k and offer_name = 'Edited' and issued = 6 from voucher_batch_summaries(b)), 'summary names the booklet';
  j := voucher_batch_export(b);
  assert jsonb_array_length(j) = 6 and j->0->>'title' = '£5 off' and j->1->>'title' = '£3 off' and j->2->>'title' = '£5 off', 'export keeps booklets together';

  -- Print: groups together, in slot order, and nothing that would not work.
  j := voucher_batch_print(b);
  assert j->'booklet'->>'title' = 'Edited' and jsonb_array_length(j->'vouchers') = 6 and (j->>'left_out')::int = 0, 'print all';
  assert j->'vouchers'->0->>'group_id' = j->'vouchers'->1->>'group_id' and j->'vouchers'->0->>'slot_label' = 'WEEK 1' and j->'vouchers'->1->>'slot_label' = 'WEEK 2', 'print order';
  assert voucher_batch_print(b2)->'vouchers'->0->>'customer_name' = 'Jane Smith', 'a named mailer has the name';
  update vouchers set status = 'revoked' where code = j->'vouchers'->0->>'code';
  update vouchers set expires_at = now() - interval '1 second', valid_from = now() - interval '1 day' where code = j->'vouchers'->1->>'code';
  update vouchers set uses_count = 1 where code = j->'vouchers'->2->>'code';
  perform claim_voucher(j->'vouchers'->3->>'code', omar);
  assert jsonb_array_length(voucher_batch_print(b)->'vouchers') = 2 and (voucher_batch_print(b)->>'left_out')::int = 4, 'dead codes are not printed';
  assert voucher_batch_print(b)::text not like '%Omar%', 'nor is whoever claimed one';
  assert voucher_batch_print(gen_random_uuid()) is null, 'unknown batch';
  j := voucher_batch_print(b3);
  assert j->'booklet' = 'null' and jsonb_array_length(j->'vouchers') = 4, 'single campaign';

  -- Analytics. Compared with what was there before, so existing orders do not matter.
  before := voucher_analytics(now() - interval '7 days');
  declare
    s text[] := (select array_agg(code order by code) from vouchers where batch_id = b3);
    m text := (select code from vouchers where batch_id = b2 and slot_order = 1);
    after jsonb;
  begin
    perform pg_temp.sale(s[1], 25, 500, 'delivered');
    perform pg_temp.sale(s[2], 15.55, 500, 'returned', p_refund => 5.55);          -- 10.00 kept
    perform pg_temp.sale(s[3], 99, 500, 'pending_approval');                       -- not charged yet
    perform pg_temp.sale(s[4], 99, 500, 'cancelled');                              -- turned down
    perform pg_temp.sale(m, 30, 500, 'preparing');
    perform pg_temp.sale(m, 99, 500, 'delivered', p_state => 'refunded');          -- voucher given back: a regular order
    perform pg_temp.sale(null, 20, 0, 'delivered');
    perform pg_temp.sale(s[1], 40, 500, 'delivered', '8 days');                    -- before the period
    after := voucher_analytics(now() - interval '7 days');

    j := pg_temp.channel(after, 'print');
    assert (j->>'issued')::int = coalesce((pg_temp.channel(before, 'print')->>'issued')::int, 0), 'selling issues nothing';
    assert (j->>'used')::int = 2 and (j->>'redeemed')::int = 2 and (j->>'discount_pence')::int = 1000 and (j->>'revenue_pence')::int = 3500, 'print ' || j;
    j := pg_temp.channel(after, 'booklet');
    assert (j->>'redeemed')::int = 1 and (j->>'revenue_pence')::int = 3000, 'booklet ' || j;
    assert (after#>>'{orders,voucher,orders}')::int - (before#>>'{orders,voucher,orders}')::int = 3
       and (after#>>'{orders,voucher,revenue_pence}')::int - (before#>>'{orders,voucher,revenue_pence}')::int = 6500, 'voucher orders';
    assert (after#>>'{orders,regular,orders}')::int - (before#>>'{orders,regular,orders}')::int = 2
       and (after#>>'{orders,regular,revenue_pence}')::int - (before#>>'{orders,regular,revenue_pence}')::int = 11900, 'regular orders';
    assert exists (select 1 from jsonb_array_elements(after->'top') t where t->>'id' = k::text and (t->>'is_booklet')::boolean and (t->>'revenue_pence')::int = 3000), 'the booklet, not its campaigns';
    j := pg_temp.channel(voucher_analytics(), 'print');
    assert (j->>'redeemed')::int = 3 and (j->>'revenue_pence')::int = 7500 and (j->>'used')::int = 2, 'all time';
    assert voucher_analytics(now() + interval '1 day') = '{"top": [], "orders": {"regular": {"orders": 0, "revenue_pence": 0}, "voucher": {"orders": 0, "revenue_pence": 0}}, "channels": []}', 'nothing yet';
  end;

  -- None of this is reachable from the public API roles, and all of it works for the server's.
  for fn in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in (
    'save_voucher_booklet', 'voucher_batch_summaries', 'voucher_batch_print', 'voucher_analytics', 'issue_voucher_batch', 'voucher_batch_export')
  loop
    assert not has_function_privilege('anon', fn, 'execute') and not has_function_privilege('authenticated', fn, 'execute'), fn::text;
    assert has_function_privilege('service_role', fn, 'execute'), fn::text;
  end loop;
  set local role service_role;
  perform save_voucher_booklet(k, meta, jsonb_build_array(pg_temp.slot(c2, 'A', 0), pg_temp.slot(c1, 'B', 7)));
  perform voucher_batch_print(b); perform voucher_analytics(); perform voucher_batch_summaries(); perform voucher_batch_export(b);
  reset role;
  raise notice 'voucher_booklets: all checks passed';
end $$;

rollback;
