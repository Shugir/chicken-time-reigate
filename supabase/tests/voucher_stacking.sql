-- Several vouchers on one order, and offers aimed at chosen deals and items. Rolls everything back.
--   docker exec -i supabase_db_chicken-time-reigate psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/voucher_stacking.sql
begin;

create function pg_temp.expect_error(p_sql text, p_state text, p_detail text default null) returns void language plpgsql as $$
declare d text;
begin
  begin
    execute p_sql;
  exception when others then
    get stacked diagnostics d = pg_exception_detail;
    if sqlstate = p_state and (p_detail is null or d = p_detail) then return; end if;
    raise exception 'expected % %, got % % (%) from: %', p_state, p_detail, sqlstate, d, sqlerrm, p_sql;
  end;
  raise exception 'expected %, got success from: %', p_state, p_sql;
end $$;

create function pg_temp.new_order(p_total numeric default 20) returns uuid language sql as $$
  insert into orders (status, total_amount) values ('pending', p_total) returning id
$$;
create function pg_temp.new_voucher(p_code text, p_campaign uuid, p_max int default 1) returns void language sql as $$
  insert into vouchers (code, campaign_id, max_uses, expires_at) values (p_code, p_campaign, p_max, now() + interval '7 days')
$$;
create function pg_temp.hold(p_order uuid, variadic p_codes text[]) returns int language sql as $$
  select reserve_vouchers(p_order, (select jsonb_agg(jsonb_build_object('code', c, 'discount_pence', 100 * n, 'source', 'manual') order by n)
    from unnest(p_codes) with ordinality x(c, n)), null, 2000, now() + interval '35 minutes', '+447700900001', null)
$$;
-- uses/reserved of each code, in the order given.
create function pg_temp.counts(variadic p_codes text[]) returns text language sql as $$
  select string_agg(v.uses_count || '/' || v.reserved_count, ' ' order by n) from unnest(p_codes) with ordinality x(c, n) join vouchers v on v.code = c
$$;

do $$
declare
  a text := '100000000001'; b text := '100000000002'; d text := '100000000003'; e text := '100000000004';
  lone text := '100000000005'; f1 text := '100000000006'; f2 text := '100000000007';
  c uuid; c_lone uuid; c_first uuid; c_top uuid; o uuid; o2 uuid; r voucher_redemptions; before jsonb; after jsonb; fn regprocedure;
begin
  insert into voucher_campaigns (name, customer_title, offer_type, discount_pence) values ('stack', '£1 off', 'fixed_cart', 100) returning id into c;
  assert (select stackable and not combines_with_codes from voucher_campaigns where id = c), 'vouchers stack by default, promo codes do not';
  insert into voucher_campaigns (name, customer_title, offer_type, discount_pence, stackable) values ('lone', '£1 off', 'fixed_cart', 100, false) returning id into c_lone;
  insert into voucher_campaigns (name, customer_title, offer_type, discount_pence, first_order_only) values ('first', '£1 off', 'fixed_cart', 100, true) returning id into c_first;
  perform pg_temp.new_voucher(x, c) from unnest(array[a, b, d, e]) x;
  perform pg_temp.new_voucher(lone, c_lone);
  perform pg_temp.new_voucher(x, c_first) from unnest(array[f1, f2]) x;

  -- Three at once, each with its own discount; asking again changes nothing.
  o := pg_temp.new_order();
  assert pg_temp.hold(o, d, a, b) = 3 and pg_temp.hold(o, a, b, d) = 3, 'three held';
  assert pg_temp.counts(a, b, d) = '0/1 0/1 0/1', 'one hold each';
  assert (select array_agg(discount_pence order by discount_pence) from voucher_redemptions where order_id = o) = array[100, 200, 300], 'own discounts';
  perform pg_temp.expect_error(format('select pg_temp.hold(%L, %L)', o, e), 'VC010', e);

  -- Abandoned: all freed. Late failure events change nothing.
  perform release_voucher(o); perform release_voucher(o);
  assert pg_temp.counts(a, b, d) = '0/0 0/0 0/0', 'all released';

  -- One refusal holds none of them, and says which.
  o2 := pg_temp.new_order(); perform pg_temp.hold(o2, b);
  o := pg_temp.new_order();
  perform pg_temp.expect_error(format('select pg_temp.hold(%L, %L, %L, %L)', o, a, b, d), 'VC006', b);
  assert pg_temp.counts(a, b, d) = '0/0 0/1 0/0' and not exists (select 1 from voucher_redemptions where order_id = o), 'nothing half held';
  perform pg_temp.expect_error(format('select pg_temp.hold(%L, %L, %L)', o, a, '999999999999'), 'VC001', '999999999999');
  perform release_voucher(o2);

  -- Four at once are refused whole.
  perform pg_temp.expect_error(format('select pg_temp.hold(%L, %L, %L, %L, %L)', o, a, b, d, e), 'VC010', e);
  assert pg_temp.counts(a, b, d, e) = '0/0 0/0 0/0 0/0', 'cap leaves nothing held';

  -- Not stackable: whichever comes first, and fine alone.
  perform pg_temp.expect_error(format('select pg_temp.hold(%L, %L, %L)', o, a, lone), 'VC008', lone);
  perform pg_temp.expect_error(format('select pg_temp.hold(%L, %L, %L)', o, lone, a), 'VC008', a);
  assert pg_temp.hold(o, lone) = 1, 'alone';
  perform release_voucher(o);

  -- Two first-order vouchers cannot share an order.
  o := pg_temp.new_order();
  perform pg_temp.expect_error(format('select pg_temp.hold(%L, %L, %L)', o, f1, f2), 'VC007', f2);
  assert pg_temp.hold(o, f1, a) = 2, 'one first-order voucher stacks with others';
  perform release_voucher(o);

  -- Paid: all spent once, however often it is reported. Refunded: all given back once.
  o := pg_temp.new_order(); perform pg_temp.hold(o, a, b, d);
  r := commit_voucher(o, 'pi_1'); perform commit_voucher(o, 'pi_1'); perform release_voucher(o);
  assert r.id is not null and pg_temp.counts(a, b, d) = '1/0 1/0 1/0', 'all spent';
  assert (select count(*) from voucher_redemptions where order_id = o and state = 'redeemed' and payment_intent_id = 'pi_1') = 3, 'all recorded';
  r := reinstate_voucher(o);
  assert r.id is not null and pg_temp.counts(a, b, d) = '0/0 0/0 0/0', 'all given back';
  r := reinstate_voucher(o); perform commit_voucher(o, 'pi_1');
  assert r.id is null and pg_temp.counts(a, b, d) = '0/0 0/0 0/0', 'only once';

  -- Paid after the holds lapsed: every use is still recorded.
  o := pg_temp.new_order(); perform pg_temp.hold(o, a, b);
  update voucher_redemptions set reserved_until = now() - interval '1 minute' where order_id = o;
  perform release_expired_voucher_reservations(); perform commit_voucher(o, 'pi_2');
  assert pg_temp.counts(a, b) = '1/0 1/0', 'late payment';
  -- Refunded before the payment report: neither can be spent later.
  o := pg_temp.new_order(); perform pg_temp.hold(o, d, e); perform reinstate_voucher(o); perform commit_voucher(o, 'pi_3');
  assert pg_temp.counts(d, e) = '0/0 0/0', 'reinstated holds stay unspent';

  -- An order counts once in the numbers, and its value is shared to the penny.
  before := voucher_analytics();
  o := pg_temp.new_order(25.01); perform pg_temp.hold(o, d, e); perform commit_voucher(o, 'pi_4');
  update orders set status = 'delivered' where id = o;
  after := voucher_analytics();
  assert (after#>>'{orders,voucher,orders}')::int - (before#>>'{orders,voucher,orders}')::int = 1, 'one order';
  assert (after#>>'{orders,voucher,revenue_pence}')::int - (before#>>'{orders,voucher,revenue_pence}')::int = 2501, 'its value once';
  assert after#>'{orders,regular}' = before#>'{orders,regular}', 'not a regular order';
  assert (select (t->>'redeemed')::int = 2 and (t->>'revenue_pence')::int = 2501 and (t->>'discount_pence')::int = 300
            from jsonb_array_elements(after->'top') t where t->>'id' = c::text), 'both vouchers in the offer';
  -- Deleting the campaign hides it from the top offers but keeps the order in the totals.
  perform delete_voucher_record('campaign', c::text);
  after := voucher_analytics();
  assert not exists (select 1 from jsonb_array_elements(after->'top') t where t->>'id' = c::text), 'archived offer hidden';
  assert (after#>>'{orders,voucher,orders}')::int - (before#>>'{orders,voucher,orders}')::int = 1, 'order still counted';

  -- An offer off a deal must name something: a deal or a menu item.
  insert into voucher_campaigns (name, customer_title, offer_type, discount_percent, applicable_item_ids) values ('t', 't', 'deal_percent', 20, array[gen_random_uuid()]);
  insert into voucher_campaigns (name, customer_title, offer_type, discount_percent, applicable_deal_ids) values ('t', 't', 'percent_cart', 20, array[gen_random_uuid()]);
  perform pg_temp.expect_error($q$insert into voucher_campaigns (name, customer_title, offer_type, discount_percent) values ('t', 't', 'deal_percent', 20)$q$, '23514');
  perform pg_temp.expect_error($q$insert into voucher_campaigns (name, customer_title, offer_type, applicable_item_ids) values ('t', 't', 'free_item', array[gen_random_uuid()])$q$, '23514');

  for fn in select oid::regprocedure from pg_proc where pronamespace = 'public'::regnamespace
      and proname in ('reserve_vouchers', 'reserve_voucher', 'commit_voucher', 'release_voucher', 'reinstate_voucher', 'voucher_analytics') loop
    assert not has_function_privilege('anon', fn, 'execute') and not has_function_privilege('authenticated', fn, 'execute'), fn::text;
    assert has_function_privilege('service_role', fn, 'execute'), fn::text;
  end loop;
  insert into voucher_campaigns (name, customer_title, offer_type, discount_pence) values ('server', '£1 off', 'fixed_cart', 100) returning id into c;
  perform pg_temp.new_voucher('100000000008', c); perform pg_temp.new_voucher('100000000009', c); o := pg_temp.new_order();
  set local role service_role;
  assert reserve_vouchers(o, '[{"code": "100000000008", "discount_pence": 1}, {"code": "100000000009", "discount_pence": 1}]', null, 2000, now() + interval '1 hour') = 2, 'works for the server';
  perform commit_voucher(o); perform reinstate_voucher(o);
  reset role;
  raise notice 'voucher_stacking: all checks passed';
end $$;

rollback;
