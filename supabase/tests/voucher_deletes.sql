-- Deleting vouchers, batches, booklets and campaigns, checked against a real database.
-- Rolls everything back.
--   docker exec -i supabase_db_chicken-time-reigate psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/voucher_deletes.sql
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

create function pg_temp.campaign(p_name text) returns uuid language sql as $$
  insert into voucher_campaigns (name, customer_title, offer_type, discount_pence) values (p_name, '£5 off', 'fixed_cart', 500) returning id
$$;
create function pg_temp.booklet(variadic p_campaigns uuid[]) returns uuid language sql as $$
  select save_voucher_booklet(null, '{"title": "Booklet", "theme_key": "brand_red", "is_active": true}',
    (select jsonb_agg(jsonb_build_object('campaign_id', c, 'start_offset_days', 0, 'duration_days', 7) order by n) from unnest(p_campaigns) with ordinality x(c, n)))
$$;
-- A print batch of p_n codes from one campaign, or p_n booklets.
create function pg_temp.issue(p_n int, p_booklet uuid, variadic p_campaigns uuid[]) returns uuid language plpgsql as $$
declare b uuid := gen_random_uuid();
begin
  perform issue_voucher_batch(b, 'batch', 'anonymous_print', null, case when p_booklet is null then p_campaigns[1] end, p_booklet,
    (select jsonb_agg(jsonb_build_object('campaign_id', c, 'valid_from', now(), 'expires_at', now() + interval '7 days') order by n) from unnest(p_campaigns) with ordinality x(c, n)),
    (select array_agg(lpad((900000000000 + (random() * 9e10)::bigint + n)::text, 12, '0')) from generate_series(1, p_n * cardinality(p_campaigns)) n),
    p_quantity => p_n);
  return b;
end $$;
create function pg_temp.code(p_batch uuid, p_campaign uuid default null) returns text language sql as $$
  select code from vouchers where batch_id = p_batch and (p_campaign is null or campaign_id = p_campaign) and uses_count + reserved_count = 0 order by code limit 1
$$;
-- Takes one use of a code through a real checkout, up to p_until.
create function pg_temp.checkout(p_code text, p_until text) returns uuid language plpgsql as $$
declare o uuid;
begin
  insert into orders (status, total_amount) values ('pending', 20) returning id into o;
  perform reserve_voucher(p_code, o, null, 500, 2500, now() + interval '35 minutes');
  if p_until = 'held' then return o; end if;
  if p_until = 'released' then perform release_voucher(o); return o; end if;
  update orders set status = 'delivered' where id = o;
  perform commit_voucher(o, 'pi_test');
  if p_until = 'given back' then perform reinstate_voucher(o); update orders set status = 'cancelled' where id = o; end if;
  return o;
end $$;

do $$
declare
  c uuid := pg_temp.campaign('one'); c2 uuid := pg_temp.campaign('two'); c3 uuid := pg_temp.campaign('three'); lone uuid := pg_temp.campaign('lone');
  b uuid; b2 uuid; k uuid; k2 uuid; o uuid; o2 uuid; o3 uuid; u uuid := pg_temp.new_user(); s text; j jsonb; before jsonb; n int;
begin
  -- One voucher ------------------------------------------------------------------
  b := pg_temp.issue(5, null, c);
  assert delete_voucher_record('voucher', '000000000000') is null, 'unknown code';

  s := pg_temp.code(b);
  j := delete_voucher_record('voucher', s, true);
  assert (j->>'deleted_codes')::int = 1 and not (j->>'archived')::boolean and j->'blocked' = 'null', 'preview ' || j;
  assert exists (select 1 from vouchers where code = s), 'a preview changes nothing';
  perform pg_temp.checkout(s, 'released');
  perform delete_voucher_record('voucher', s);
  assert not exists (select 1 from vouchers where code = s), 'unused: gone, abandoned checkout and all';
  assert delete_voucher_record('voucher', s) is null, 'twice';

  s := pg_temp.code(b);
  o := pg_temp.checkout(s, 'held');
  assert delete_voucher_record('voucher', s, true)->>'blocked' = 'in_checkout', 'preview says held';
  perform pg_temp.expect_error(format('select delete_voucher_record(''voucher'', %L)', s), 'VA008');
  perform pg_temp.expect_error(format('select delete_voucher_record(''batch'', %L)', b), 'VA008');
  perform pg_temp.expect_error(format('select delete_voucher_record(''campaign'', %L)', c), 'VA008');
  assert (select count(*) from vouchers where batch_id = b) = 4, 'a refusal leaves everything';

  -- The payment arrives, and now it is part of an order.
  update orders set status = 'delivered' where id = o;
  perform commit_voucher(o, 'pi_test');
  before := voucher_analytics();
  j := delete_voucher_record('voucher', s);
  assert (j->>'archived')::boolean and (j->>'deleted_codes')::int = 0, 'archived ' || j;
  assert (select status = 'revoked' and deleted_at is not null from vouchers where code = s), 'revoked and hidden';
  assert (select state = 'redeemed' and discount_pence = 500 from voucher_redemptions where order_id = o), 'the order keeps its record';
  assert voucher_analytics() = before, 'and its numbers';
  assert delete_voucher_record('voucher', s) is null, 'cannot be deleted again';
  perform pg_temp.expect_error(format('select adjust_voucher(%L, ''resume'')', s), 'VA003');
  perform pg_temp.expect_error(format('update vouchers set status = ''active'' where code = %L', s), '23514');
  insert into orders (status, total_amount) values ('pending', 20) returning id into o2;
  perform pg_temp.expect_error(format('select reserve_voucher(%L, %L, null, 500, 2500, now() + interval ''1 hour'')', s, o2), 'VC002');

  -- Given back after a cancelled order: the order still points at it.
  s := pg_temp.code(b);
  o3 := pg_temp.checkout(s, 'given back');
  assert (delete_voucher_record('voucher', s)->>'archived')::boolean and exists (select 1 from voucher_redemptions where order_id = o3), 'given back is history too';

  -- Batches ------------------------------------------------------------------------
  assert (select issued = 2 and revoked = 0 from voucher_batch_summaries(b)), 'archived codes leave the counts';
  assert jsonb_array_length(voucher_batch_export(b)) = 2 and (voucher_batch_print(b)->>'left_out')::int = 0, 'and the export and print sheet';
  j := delete_voucher_record('batch', b::text);
  assert j @> '{"archived": true, "deleted_codes": 2, "archived_codes": 0, "deleted_batches": 0, "archived_batches": 1}', 'mixed batch ' || j;
  assert (select deleted_at is not null from voucher_batches where id = b) and (select count(*) from vouchers where batch_id = b) = 2, 'only the used codes stay';
  assert not exists (select 1 from voucher_batch_summaries() where id = b) and voucher_batch_print(b) is null, 'out of the history';
  assert exists (select 1 from voucher_redemptions r join orders x on x.id = r.order_id join vouchers v on v.id = r.voucher_id where x.id = o), 'orders still find theirs';

  b := gen_random_uuid();
  perform set_marketing_opt_in(u, true, 'admin');
  perform issue_voucher_batch(b, 'mail', 'single_customer', null, c, null,
    jsonb_build_array(jsonb_build_object('campaign_id', c, 'valid_from', now(), 'expires_at', now() + interval '7 days')), array['912345678901'], p_user_id => u, p_email => true);
  assert (select count(*) from voucher_email_logs where batch_id = b) = 1, 'an email log to remove';
  j := delete_voucher_record('batch', b::text);
  assert j @> '{"archived": false, "deleted_codes": 1, "deleted_batches": 1}', 'unused batch ' || j;
  assert not exists (select 1 from voucher_batches where id = b) and not exists (select 1 from vouchers where batch_id = b)
     and not exists (select 1 from voucher_email_logs where batch_id = b), 'batch, codes and email log gone';
  assert delete_voucher_record('batch', gen_random_uuid()::text) is null, 'unknown batch';

  -- Booklets -----------------------------------------------------------------------
  k := pg_temp.booklet(c, c2);
  b := pg_temp.issue(2, k, c, c2);
  j := delete_voucher_record('booklet', k::text);
  assert j @> '{"archived": false, "deleted_codes": 4, "deleted_batches": 1}', 'unused booklet ' || j;
  assert not exists (select 1 from voucher_booklets where id = k) and not exists (select 1 from voucher_booklet_slots where booklet_id = k)
     and not exists (select 1 from voucher_batches where id = b), 'all gone';
  assert exists (select 1 from voucher_campaigns where id = c2), 'its campaigns stay';

  k := pg_temp.booklet(c, c2);
  b := pg_temp.issue(2, k, c, c2); b2 := pg_temp.issue(1, k, c, c2);
  o := pg_temp.checkout(pg_temp.code(b, c2), 'held');
  perform pg_temp.expect_error(format('select delete_voucher_record(''booklet'', %L)', k), 'VA008');
  perform commit_voucher(o, 'pi_test');
  before := voucher_analytics();
  j := delete_voucher_record('booklet', k::text);
  assert j @> '{"archived": true, "deleted_codes": 5, "archived_codes": 1, "deleted_batches": 1, "archived_batches": 1}', 'used booklet ' || j;
  assert (select deleted_at is not null and not is_active from voucher_booklets where id = k), 'hidden and off';
  assert voucher_analytics()->'orders' = before->'orders' and exists (select 1 from voucher_redemptions where order_id = o), 'orders and revenue unchanged';
  assert save_voucher_booklet(k, '{"title": "Back", "theme_key": "brand_red", "is_active": true}', jsonb_build_array(
    jsonb_build_object('campaign_id', c, 'start_offset_days', 0, 'duration_days', 7), jsonb_build_object('campaign_id', c2, 'start_offset_days', 0, 'duration_days', 7))) is null, 'an archived booklet cannot be edited';

  -- Campaigns -----------------------------------------------------------------------
  perform set_signup_offer(lone);
  insert into voucher_batches (id, batch_name, issuance_mode, campaign_id) values (lone, 'Signup', 'signup_auto', lone);
  assert delete_voucher_record('campaign', lone::text, true)->>'blocked' = 'signup_offer', 'preview says signup offer';
  perform pg_temp.expect_error(format('select delete_voucher_record(''campaign'', %L)', lone), 'VA009');
  -- Its batch too: without the email log, recent customers would all be sent a second code.
  perform pg_temp.expect_error(format('select delete_voucher_record(''batch'', %L)', lone), 'VA009');
  perform set_signup_offer(null);
  j := delete_voucher_record('campaign', lone::text);
  assert j @> '{"archived": false, "deleted_batches": 1}' and not exists (select 1 from voucher_campaigns where id = lone), 'once switched off ' || j;

  -- c3 is in a booklet of three and a booklet of two, both issued.
  k := pg_temp.booklet(c, c2, c3); k2 := pg_temp.booklet(c2, c3);
  b := pg_temp.issue(1, k, c, c2, c3); b2 := pg_temp.issue(2, null, c3);
  j := delete_voucher_record('campaign', c3::text, true);
  assert j @> '{"archived": false, "deleted_codes": 3, "deleted_batches": 1, "booklets": 2, "booklets_switched_off": 1}', 'campaign preview ' || j;
  assert delete_voucher_record('campaign', c3::text) = j - 'blocked', 'does what the preview said';
  assert not exists (select 1 from voucher_campaigns where id = c3) and not exists (select 1 from voucher_batches where id = b2), 'gone';
  assert (select count(*) from vouchers where batch_id = b) = 2, 'the rest of the booklet batch stays';
  assert (select is_active from voucher_booklets where id = k) and (select count(*) from voucher_booklet_slots where booklet_id = k) = 2, 'a booklet of two goes on';
  assert not (select is_active from voucher_booklets where id = k2), 'a booklet of one is switched off';

  -- c2 is used on orders, in b and in the archived booklet above.
  o := pg_temp.checkout(pg_temp.code(b, c2), 'paid');
  before := voucher_analytics();
  j := delete_voucher_record('campaign', c2::text);
  assert (j->>'archived')::boolean and (j->>'archived_codes')::int = 1, 'used campaign ' || j;
  assert (select deleted_at is not null and not is_active from voucher_campaigns where id = c2), 'archived';
  assert (select deleted_at is null from voucher_batches where id = b), 'a batch with other live codes stays in the history';
  assert voucher_analytics()->'orders' = before->'orders' and (select state = 'redeemed' from voucher_redemptions where order_id = o), 'orders unchanged';
  perform pg_temp.expect_error(format('select set_signup_offer(%L)', c2), 'VA004');
  perform pg_temp.expect_error(format('select pg_temp.booklet(%L, %L)', c, c2), '23503');
  perform pg_temp.expect_error(format('select pg_temp.issue(1, null, %L)', c2), 'VA004');

  -- When the last live codes of a booklet batch go, so does the batch.
  j := delete_voucher_record('campaign', c::text);
  assert (select deleted_at is not null from voucher_batches where id = b), 'archived with the used code in it';
  select count(*) into n from voucher_redemptions r left join vouchers v on v.id = r.voucher_id where v.id is null;
  assert n = 0, 'no redemption without its voucher';

  -- Access ---------------------------------------------------------------------------
  assert not has_function_privilege('anon', 'delete_voucher_record(text, text, boolean)', 'execute')
     and not has_function_privilege('authenticated', 'delete_voucher_record(text, text, boolean)', 'execute'), 'not for the public roles';
  k := pg_temp.booklet(pg_temp.campaign('x'), pg_temp.campaign('y'));
  set local role service_role;
  assert delete_voucher_record('booklet', k::text) is not null, 'works for the server';
  reset role;
  raise notice 'voucher_deletes: all checks passed';
end $$;

rollback;
