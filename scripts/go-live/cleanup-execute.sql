-- GO-LIVE CLEAN-UP: THIS DELETES DATA AND CANNOT BE UNDONE.
-- Take a database backup first. Then paste the whole file into the SQL Editor of the LIVE
-- Supabase project and press Run once.
--
-- It is all or nothing. If anything differs from the dry run of 1 Jan 2027, it stops with
-- "STOPPED: ..." and no row is changed. Running it a second time also stops, for the same reason.
--
-- There is no order number to reset: orders.short_ref is generated from the order's random id.

BEGIN;
SET LOCAL lock_timeout = '10s';
-- No order or voucher can change while this runs.
LOCK TABLE public.orders, public.vouchers IN SHARE ROW EXCLUSIVE MODE;

DO $cleanup$
DECLARE
  -- From the live dry run.
  want_orders    constant int := 14;
  want_items     constant int := 39;
  want_refunds   constant int := 8;
  want_loyalty   constant int := 19;
  want_customers constant int := 2;
  want_staff     constant int := 2;
  want_vouchers  constant int := 4;
  joined_before  constant timestamptz := '2027-01-01 00:00+00';

  kept_sql constant text := $q$
    SELECT jsonb_build_object(
      'menu_items', (SELECT count(*) FROM public.menu_items),
      'categories', (SELECT count(*) FROM public.categories),
      'deals', (SELECT count(*) FROM public.deals),
      'deal_sections', (SELECT count(*) FROM public.deal_sections),
      'deal_categories', (SELECT count(*) FROM public.deal_categories),
      'combo_discounts', (SELECT count(*) FROM public.combo_discounts),
      'promotions', (SELECT count(*) FROM public.promotions),
      'voucher_campaigns', (SELECT count(*) FROM public.voucher_campaigns),
      'voucher_booklets', (SELECT count(*) FROM public.voucher_booklets),
      'voucher_booklet_slots', (SELECT count(*) FROM public.voucher_booklet_slots),
      'voucher_batches', (SELECT count(*) FROM public.voucher_batches),
      'vouchers', (SELECT count(*) FROM public.vouchers),
      'staff_permissions', (SELECT count(*) FROM public.staff_permissions),
      'drivers', (SELECT count(*) FROM public.drivers),
      'loyalty_tiers', (SELECT count(*) FROM public.loyalty_tiers),
      'loyalty_rates', (SELECT count(*) FROM public.loyalty_rates),
      'store_settings', (SELECT count(*) FROM public.store_settings),
      'staff logins', (SELECT count(*) FROM auth.users WHERE id = ANY ($1)),
      'staff profiles', (SELECT count(*) FROM public.profiles WHERE id = ANY ($1)),
      'staff addresses', (SELECT count(*) FROM public.customer_addresses WHERE user_id = ANY ($1)))
  $q$;

  staff     uuid[];
  customers uuid[];
  before    jsonb;
  after     jsonb;
  n         int;
BEGIN
  -- Staff: every role, matched by email or id, plus any login linked to a driver.
  SELECT coalesce(array_agg(u.id), '{}') INTO staff FROM auth.users u
   WHERE EXISTS (SELECT 1 FROM public.staff_permissions s
                  WHERE s.user_id = u.id OR lower(trim(s.email)) = lower(trim(u.email)))
      OR EXISTS (SELECT 1 FROM public.drivers d WHERE d.user_id = u.id);
  SELECT coalesce(array_agg(u.id), '{}') INTO customers FROM auth.users u WHERE u.id <> ALL (staff);

  -- 1. Safety stops --------------------------------------------------------------------------
  SELECT count(*) INTO n FROM public.orders WHERE stripe_session_id IS NULL OR stripe_session_id NOT LIKE 'cs\_test\_%';
  IF n > 0 THEN RAISE EXCEPTION 'STOPPED: % order(s) were not paid in Stripe test mode', n; END IF;

  SELECT count(*) INTO n FROM public.orders;
  IF n <> want_orders THEN RAISE EXCEPTION 'STOPPED: % orders, expected %', n, want_orders; END IF;
  SELECT count(*) INTO n FROM public.order_items;
  IF n <> want_items THEN RAISE EXCEPTION 'STOPPED: % order items, expected %', n, want_items; END IF;
  SELECT count(*) INTO n FROM public.refunds;
  IF n <> want_refunds THEN RAISE EXCEPTION 'STOPPED: % refunds, expected %', n, want_refunds; END IF;
  SELECT count(*) INTO n FROM public.loyalty_transactions;
  IF n <> want_loyalty THEN RAISE EXCEPTION 'STOPPED: % loyalty transactions, expected %', n, want_loyalty; END IF;
  SELECT count(*) INTO n FROM public.vouchers;
  IF n <> want_vouchers THEN RAISE EXCEPTION 'STOPPED: % vouchers, expected %', n, want_vouchers; END IF;
  IF cardinality(staff) <> want_staff THEN
    RAISE EXCEPTION 'STOPPED: % staff logins, expected %', cardinality(staff), want_staff; END IF;
  IF cardinality(customers) <> want_customers THEN
    RAISE EXCEPTION 'STOPPED: % customer logins, expected %', cardinality(customers), want_customers; END IF;
  SELECT count(*) INTO n FROM auth.users WHERE id = ANY (customers) AND created_at >= joined_before;
  IF n > 0 THEN RAISE EXCEPTION 'STOPPED: % customer(s) joined after the dry run', n; END IF;

  EXECUTE kept_sql INTO before USING staff;

  -- 2. Keep every voucher ----------------------------------------------------------------------
  -- Unassign first: deleting a login would delete its vouchers.
  UPDATE public.vouchers SET assigned_user_id = NULL, claimed_at = NULL WHERE assigned_user_id = ANY (customers);
  UPDATE public.vouchers SET uses_count = 0, reserved_count = 0 WHERE uses_count <> 0 OR reserved_count <> 0;

  -- 3. Delete the test data --------------------------------------------------------------------
  DELETE FROM public.voucher_redemptions;
  DELETE FROM public.voucher_email_logs;
  DELETE FROM public.voucher_attempts;
  DELETE FROM public.unlocked_rewards;
  DELETE FROM public.loyalty_transactions;
  DELETE FROM public.orders;                            -- also order_items and refunds
  DELETE FROM auth.users WHERE id = ANY (customers);    -- also their profile, addresses and consent

  -- 4. Test points on staff accounts. A tier set by hand stays. --------------------------------
  UPDATE public.profiles SET loyalty_points = 0, lifetime_points_earned = 0,
         current_tier_id = CASE WHEN tier_is_manual THEN current_tier_id
                                ELSE (SELECT id FROM public.loyalty_tiers ORDER BY threshold LIMIT 1) END
   WHERE id = ANY (staff) AND (loyalty_points <> 0 OR lifetime_points_earned <> 0);

  -- 5. Prove it, or undo everything ------------------------------------------------------------
  EXECUTE kept_sql INTO after USING staff;
  IF after IS DISTINCT FROM before THEN RAISE EXCEPTION 'STOPPED: protected data changed. Before % After %', before, after; END IF;
  SELECT (SELECT count(*) FROM public.orders) + (SELECT count(*) FROM public.order_items) + (SELECT count(*) FROM public.refunds)
       + (SELECT count(*) FROM public.loyalty_transactions) + (SELECT count(*) FROM public.voucher_redemptions)
       + (SELECT count(*) FROM public.voucher_email_logs) + (SELECT count(*) FROM auth.users WHERE id <> ALL (staff))
    INTO n;
  IF n <> 0 THEN RAISE EXCEPTION 'STOPPED: % test rows were left behind', n; END IF;
END
$cleanup$;

COMMIT;

-- The result to check.
SELECT 'orders' AS item, count(*) AS now, 0 AS expected FROM public.orders
UNION ALL SELECT 'order_items', count(*), 0 FROM public.order_items
UNION ALL SELECT 'refunds', count(*), 0 FROM public.refunds
UNION ALL SELECT 'loyalty_transactions', count(*), 0 FROM public.loyalty_transactions
UNION ALL SELECT 'points left on accounts', coalesce(sum(loyalty_points + lifetime_points_earned), 0), 0 FROM public.profiles
UNION ALL SELECT 'voucher uses left', coalesce(sum(uses_count + reserved_count), 0), 0 FROM public.vouchers
UNION ALL SELECT 'logins (owners)', count(*), 2 FROM auth.users
UNION ALL SELECT 'vouchers', count(*), 4 FROM public.vouchers
UNION ALL SELECT 'products', count(*), 111 FROM public.menu_items
UNION ALL SELECT 'deals', count(*), 65 FROM public.deals
UNION ALL SELECT 'staff list', count(*), 3 FROM public.staff_permissions;
