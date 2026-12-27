-- The customer console at /admin/customers: staff notes, blocking an account from ordering,
-- a tier set by hand, and a record of who changed what.
-- Additive, except that customers may now read only the profile columns named below.
-- To undo: restore adjust_loyalty from 20261217000000, GRANT SELECT ON public.profiles TO anon, authenticated,
-- then drop the three new functions, customer_admin_actions and the three columns.

ALTER TABLE public.profiles
  ADD COLUMN internal_notes text CHECK (char_length(internal_notes) <= 2000),
  ADD COLUMN is_suspended   boolean NOT NULL DEFAULT false,
  ADD COLUMN tier_is_manual boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.profiles.internal_notes IS 'Staff only. Not readable by the customer: see the column grants.';
COMMENT ON COLUMN public.profiles.is_suspended IS 'Blocked from ordering. Checked by /api/checkout.';
COMMENT ON COLUMN public.profiles.tier_is_manual IS 'Staff chose the tier, so earning points leaves it alone.';

-- A customer can read their own row, so what they may see is set by column. A column added
-- later stays private until it is granted here.
REVOKE SELECT ON public.profiles FROM anon, authenticated;
GRANT SELECT (id, full_name, phone, address, created_at, updated_at, loyalty_points, lifetime_points_earned, current_tier_id)
  ON public.profiles TO anon, authenticated;

-- 1. What staff did ------------------------------------------------------------------
-- Written and read by the server only, and never changed. It goes when the customer's account
-- is deleted, as it holds their old contact details.
CREATE TABLE public.customer_admin_actions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,  -- null for an export
  actor_id    uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  actor_email text NOT NULL,
  action      text NOT NULL,
  detail      jsonb NOT NULL DEFAULT '{}',
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX customer_admin_actions_customer_idx ON public.customer_admin_actions (customer_id, created_at DESC);
ALTER TABLE public.customer_admin_actions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.customer_admin_actions FROM public, anon, authenticated, service_role;
GRANT SELECT, INSERT ON public.customer_admin_actions TO service_role;

-- 2. Earning points keeps a tier set by hand -------------------------------------------
CREATE OR REPLACE FUNCTION public.adjust_loyalty(uid uuid, delta integer)
RETURNS void LANGUAGE sql SET search_path TO 'public', 'pg_temp' AS $$
  INSERT INTO profiles (id, loyalty_points, lifetime_points_earned, current_tier_id)
  VALUES (
    uid,
    GREATEST(0, delta),
    GREATEST(0, delta),
    (SELECT id FROM loyalty_tiers
      WHERE threshold <= GREATEST(0, delta)
      ORDER BY threshold DESC LIMIT 1)
  )
  ON CONFLICT (id) DO UPDATE
  SET loyalty_points         = GREATEST(0, profiles.loyalty_points + delta),
      lifetime_points_earned = profiles.lifetime_points_earned + GREATEST(0, delta),
      current_tier_id        = CASE
        WHEN profiles.tier_is_manual AND profiles.current_tier_id IS NOT NULL THEN profiles.current_tier_id
        ELSE COALESCE(
          (SELECT id FROM loyalty_tiers
            WHERE threshold <= profiles.lifetime_points_earned + GREATEST(0, delta)
            ORDER BY threshold DESC LIMIT 1),
          profiles.current_tier_id
        )
      END;
$$;

-- 3. Is this order from a blocked account? ----------------------------------------------
-- By account, or by the email typed into a guest checkout. Never by phone: a customer can put
-- any number on their own account, which would let one blocked customer block somebody else.
CREATE FUNCTION public.ordering_suspended(p_user_id uuid, p_email text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
  SELECT EXISTS (
    SELECT 1 FROM profiles p JOIN auth.users u ON u.id = p.id
     WHERE p.is_suspended AND (p.id = p_user_id OR lower(u.email) = lower(trim(p_email))))
$$;

-- 4. The directory ------------------------------------------------------------------------
-- "Orders" follow the VIP rule in voucher_segment_customers. "Spend" follows isPaidSale in
-- lib/admin/pipeline.ts, less refunds.
-- ponytail: adds up every account's orders on each call. Keep totals on profiles if the shop
-- ever has enough customers for this to be slow.
CREATE FUNCTION public.admin_customer_directory(
  p_id uuid DEFAULT NULL,
  p_text text DEFAULT NULL, p_phone text DEFAULT NULL, p_postcode text DEFAULT NULL,
  p_ref text DEFAULT NULL, p_order_id uuid DEFAULT NULL,
  p_orders text DEFAULT 'all', p_tier uuid DEFAULT NULL, p_marketing text DEFAULT 'all', p_status text DEFAULT 'all',
  p_sort text DEFAULT 'recent', p_limit integer DEFAULT 25, p_offset integer DEFAULT 0
) RETURNS TABLE (
  id uuid, email text, full_name text, phone text, joined_at timestamptz,
  is_suspended boolean, staff_role text,
  loyalty_points integer, lifetime_points integer, tier_id uuid, tier_name text, tier_is_manual boolean,
  marketing text, orders bigint, spend_pence bigint, last_order_at timestamptz, active_vouchers bigint,
  total bigint
) LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
  WITH rows AS (
    SELECT u.id, u.email::text AS email, p.full_name, p.phone, u.created_at AS joined_at,
           COALESCE(p.is_suspended, false) AS is_suspended,
           (SELECT s.role FROM staff_permissions s
             WHERE s.user_id = u.id OR lower(s.email) = lower(u.email)
             ORDER BY (s.role = 'owner') DESC LIMIT 1) AS staff_role,
           COALESCE(p.loyalty_points, 0) AS loyalty_points, COALESCE(p.lifetime_points_earned, 0) AS lifetime_points,
           t.id AS tier_id, t.name AS tier_name, COALESCE(p.tier_is_manual, false) AS tier_is_manual,
           CASE WHEN m.marketing_unsubscribed_at IS NOT NULL THEN 'unsubscribed'
                WHEN m.marketing_email_opt_in THEN 'opted_in' ELSE 'not_opted_in' END AS marketing,
           COALESCE(o.orders, 0) AS orders, COALESCE(o.spend_pence, 0) AS spend_pence, o.last_order_at,
           (SELECT count(*) FROM vouchers v
             WHERE v.assigned_user_id = u.id AND v.status = 'active' AND v.deleted_at IS NULL
               AND v.uses_count < v.max_uses AND v.valid_from <= now() AND v.expires_at > now()) AS active_vouchers
      FROM auth.users u
      LEFT JOIN profiles p ON p.id = u.id
      LEFT JOIN loyalty_tiers t ON t.id = p.current_tier_id
      LEFT JOIN customer_marketing_preferences m ON m.user_id = u.id
      LEFT JOIN (
        SELECT user_id,
               count(*) FILTER (WHERE status NOT IN ('pending', 'cancelled', 'failed')) AS orders,
               max(created_at) FILTER (WHERE status NOT IN ('pending', 'cancelled', 'failed')) AS last_order_at,
               round(100 * sum(total_amount - COALESCE(refunded_amount, 0)) FILTER (
                 WHERE status NOT IN ('pending', 'pending_approval', 'cancelled')
                    OR (status = 'cancelled' AND stripe_payment_intent_id <> ''
                        AND (accepted_at IS NOT NULL OR refunded_amount > 0))))::bigint AS spend_pence
          FROM orders WHERE user_id IS NOT NULL GROUP BY user_id
      ) o ON o.user_id = u.id
     WHERE u.deleted_at IS NULL
       AND (p_id IS NULL OR u.id = p_id)
       AND (
         (p_text IS NULL AND p_phone IS NULL AND p_postcode IS NULL AND p_ref IS NULL AND p_order_id IS NULL)
         OR position(lower(p_text) IN lower(u.email)) > 0
         OR position(lower(p_text) IN lower(p.full_name)) > 0
         OR position(p_phone IN regexp_replace(p.phone, '\D', '', 'g')) > 0
         OR EXISTS (SELECT 1 FROM customer_addresses a WHERE a.user_id = u.id
                     AND starts_with(upper(regexp_replace(a.postcode, '\s', '', 'g')), p_postcode))
         OR EXISTS (SELECT 1 FROM orders x WHERE x.user_id = u.id AND (
                      x.id = p_order_id OR x.short_ref = p_ref
                      OR starts_with(upper(regexp_replace(x.delivery_postcode, '\s', '', 'g')), p_postcode)))
       )
  )
  SELECT rows.*, count(*) OVER () FROM rows
   WHERE CASE p_orders WHEN 'none' THEN rows.orders = 0 WHEN 'some' THEN rows.orders BETWEEN 1 AND 4
                       WHEN 'vip' THEN rows.orders >= 5 ELSE true END
     AND (p_tier IS NULL OR rows.tier_id = p_tier)
     AND (p_marketing = 'all' OR rows.marketing = p_marketing)
     AND CASE p_status WHEN 'active' THEN NOT rows.is_suspended WHEN 'suspended' THEN rows.is_suspended ELSE true END
   ORDER BY CASE p_sort WHEN 'spend' THEN rows.spend_pence WHEN 'orders' THEN rows.orders
                        WHEN 'points' THEN rows.loyalty_points END DESC NULLS LAST,
            CASE p_sort WHEN 'recent' THEN rows.last_order_at WHEN 'newest' THEN rows.joined_at END DESC NULLS LAST,
            CASE WHEN p_sort = 'name' THEN lower(COALESCE(NULLIF(rows.full_name, ''), rows.email)) END,
            rows.id
   LIMIT p_limit OFFSET p_offset
$$;

-- 5. Changing a customer, with its audit row, in one transaction ---------------------------
-- p_changes holds only what is to change: full_name, phone, internal_notes, is_suspended, and
-- tier (a tier id, or 'auto' to follow lifetime points again). The route checks who may do what.
CREATE FUNCTION public.admin_update_customer(
  p_customer uuid, p_actor uuid, p_actor_email text, p_changes jsonb, p_reason text DEFAULT NULL
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
DECLARE
  old profiles; new profiles; diff jsonb;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM auth.users WHERE id = p_customer AND deleted_at IS NULL) THEN
    RAISE EXCEPTION 'no such customer' USING ERRCODE = 'P0002';
  END IF;
  INSERT INTO profiles (id) VALUES (p_customer) ON CONFLICT (id) DO NOTHING;
  SELECT * INTO old FROM profiles WHERE id = p_customer FOR UPDATE;

  UPDATE profiles p SET
    full_name      = CASE WHEN p_changes ? 'full_name' THEN p_changes ->> 'full_name' ELSE p.full_name END,
    phone          = CASE WHEN p_changes ? 'phone' THEN p_changes ->> 'phone' ELSE p.phone END,
    internal_notes = CASE WHEN p_changes ? 'internal_notes' THEN p_changes ->> 'internal_notes' ELSE p.internal_notes END,
    is_suspended   = CASE WHEN p_changes ? 'is_suspended' THEN (p_changes ->> 'is_suspended')::boolean ELSE p.is_suspended END,
    tier_is_manual = CASE WHEN p_changes ? 'tier' THEN p_changes ->> 'tier' <> 'auto' ELSE p.tier_is_manual END,
    current_tier_id = CASE
      WHEN NOT p_changes ? 'tier' THEN p.current_tier_id
      WHEN p_changes ->> 'tier' <> 'auto' THEN (p_changes ->> 'tier')::uuid
      ELSE (SELECT t.id FROM loyalty_tiers t WHERE t.threshold <= p.lifetime_points_earned ORDER BY t.threshold DESC LIMIT 1)
    END
  WHERE p.id = p_customer RETURNING * INTO new;

  SELECT jsonb_object_agg(n.key, jsonb_build_object('from', o.value, 'to', n.value)) INTO diff
    FROM jsonb_each(to_jsonb(new)) n JOIN jsonb_each(to_jsonb(old)) o USING (key)
   WHERE n.value IS DISTINCT FROM o.value AND n.key <> 'updated_at';
  IF diff IS NULL THEN RETURN; END IF;

  INSERT INTO customer_admin_actions (customer_id, actor_id, actor_email, action, detail)
  VALUES (p_customer, p_actor, p_actor_email,
          CASE WHEN diff ? 'is_suspended' THEN CASE WHEN new.is_suspended THEN 'suspended' ELSE 'reactivated' END
               WHEN diff ? 'current_tier_id' OR diff ? 'tier_is_manual' THEN 'tier' ELSE 'profile' END,
          jsonb_strip_nulls(jsonb_build_object('reason', p_reason)) || jsonb_build_object('changes', diff));
END $$;

-- All three read auth.users and skip row security, so the browser's keys must not reach them.
REVOKE ALL ON FUNCTION public.ordering_suspended(uuid, text),
  public.admin_customer_directory(uuid, text, text, text, text, uuid, text, uuid, text, text, text, integer, integer),
  public.admin_update_customer(uuid, uuid, text, jsonb, text) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ordering_suspended(uuid, text),
  public.admin_customer_directory(uuid, text, text, text, text, uuid, text, uuid, text, text, text, integer, integer),
  public.admin_update_customer(uuid, uuid, text, jsonb, text) TO service_role;
