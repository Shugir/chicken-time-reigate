-- Taking back the points a refund undoes, as one locked step. The app used to read what was owed
-- and then deduct it, so two part refunds handled at the same moment each took the points for both.
-- Additive. To undo: drop the function.
--
-- Takes the refunded share of the food, since the delivery fee earned no points, less anything
-- already taken for this order. Never more than the balance: points already spent stay spent.
-- The ledger row carries the refund's own id, so one refund is never charged twice. The order is
-- locked first, as in finalize_refund and record_stripe_refund. Returns the points taken.
CREATE FUNCTION public.take_back_refund_points(p_order_id uuid, p_refund_id uuid)
RETURNS integer LANGUAGE plpgsql SET search_path TO 'public', 'pg_temp' AS $$
DECLARE
  v_order    orders;
  v_user     uuid;
  v_earned   integer;
  v_taken    integer;
  v_balance  integer;
  v_food     bigint;
  v_refunded bigint;
  v_points   integer;
BEGIN
  SELECT * INTO v_order FROM orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND
     OR EXISTS (SELECT 1 FROM loyalty_transactions WHERE id = p_refund_id)
     -- It may have failed since the caller last looked.
     OR NOT EXISTS (SELECT 1 FROM refunds WHERE id = p_refund_id AND order_id = p_order_id AND status = 'succeeded') THEN
    RETURN 0;
  END IF;

  SELECT user_id INTO v_user FROM loyalty_transactions WHERE order_id = p_order_id AND type = 'earn' LIMIT 1;
  IF v_user IS NULL THEN RETURN 0; END IF;
  SELECT loyalty_points INTO v_balance FROM profiles WHERE id = v_user FOR UPDATE;

  SELECT COALESCE(sum(points) FILTER (WHERE type = 'earn'), 0), COALESCE(-sum(points) FILTER (WHERE type = 'admin_debit'), 0)
    INTO v_earned, v_taken FROM loyalty_transactions WHERE order_id = p_order_id;
  SELECT COALESCE(sum(amount_pence), 0) INTO v_refunded
    FROM refunds WHERE order_id = p_order_id AND status = 'succeeded' AND refund_type <> 'delivery';
  v_food := round((v_order.total_amount - COALESCE(v_order.delivery_fee, 0)) * 100);

  v_points := CASE WHEN v_refunded = 0 THEN 0 WHEN v_refunded >= v_food THEN v_earned ELSE v_earned * v_refunded / v_food END;
  v_points := LEAST(v_points - v_taken, COALESCE(v_balance, 0));
  IF v_points <= 0 THEN RETURN 0; END IF;

  INSERT INTO loyalty_transactions (id, user_id, order_id, points, type, note)
  VALUES (p_refund_id, v_user, p_order_id, -v_points, 'admin_debit', 'Order refunded');
  PERFORM adjust_loyalty(v_user, -v_points);
  RETURN v_points;
END $$;

REVOKE ALL ON FUNCTION public.take_back_refund_points(uuid, uuid) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.take_back_refund_points(uuid, uuid) TO service_role;
