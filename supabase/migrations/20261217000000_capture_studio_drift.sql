-- Schema changes made directly on the local database (Studio) that never made it
-- into a migration. Generated with `supabase db diff --local`, minus platform noise
-- (public schema GRANT/REVOKE churn, rls_auto_enable helper). Idempotent so it is
-- safe on databases that already have some of it.

CREATE EXTENSION IF NOT EXISTS "pg_net" SCHEMA "extensions";

ALTER TYPE public.order_status ADD VALUE IF NOT EXISTS 'returned'  BEFORE 'pending_approval';
ALTER TYPE public.order_status ADD VALUE IF NOT EXISTS 'cancelled' BEFORE 'pending_approval';
ALTER TYPE public.order_status ADD VALUE IF NOT EXISTS 'failed'    BEFORE 'pending_approval';

ALTER TABLE public.combo_discounts      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.loyalty_transactions ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.menu_items        ADD COLUMN IF NOT EXISTS sold_out_extras text[] NOT NULL DEFAULT '{}'::text[];
ALTER TABLE public.orders            ADD COLUMN IF NOT EXISTS driver_notes text;
ALTER TABLE public.staff_permissions ADD COLUMN IF NOT EXISTS user_id uuid;

ALTER TABLE public.profiles
  ALTER COLUMN current_tier_id SET DEFAULT '3f3e1f42-1efe-49c6-ae34-3ff302cb10c7'::uuid;

SET check_function_bodies = off;

CREATE OR REPLACE FUNCTION public.adjust_loyalty (
  uid   uuid,
  delta integer
)
  RETURNS void
  LANGUAGE sql
  SET search_path TO 'public', 'pg_temp'
  AS $function$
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
      current_tier_id        = COALESCE(
        (SELECT id FROM loyalty_tiers
          WHERE threshold <= profiles.lifetime_points_earned + GREATEST(0, delta)
          ORDER BY threshold DESC LIMIT 1),
        profiles.current_tier_id
      );
$function$;

CREATE OR REPLACE FUNCTION public.redeem_loyalty_points (
  uid  uuid,
  cost integer
)
  RETURNS integer
  LANGUAGE sql
  SET search_path TO 'public', 'pg_temp'
  AS $function$
  UPDATE profiles
  SET loyalty_points = loyalty_points - cost
  WHERE id = uid AND loyalty_points >= cost
  RETURNING loyalty_points;
$function$;

CREATE OR REPLACE FUNCTION public.redeem_reward (
  p_uid          uuid,
  p_promotion_id uuid,
  p_order_id     uuid
)
  RETURNS jsonb
  LANGUAGE plpgsql
  SET search_path TO 'public', 'pg_temp'
  AS $function$
DECLARE
  v_promo        promotions%ROWTYPE;
  v_req_sort     integer;
  v_user_sort    integer;
  v_prior_used   timestamptz;
  v_prior_exists boolean;
  v_charged      integer;
  v_balance      integer;
BEGIN
  -- Lock the promo: an admin edit must not change what is being bought between
  -- the eligibility checks and the charge.
  SELECT * INTO v_promo FROM promotions WHERE id = p_promotion_id FOR UPDATE;

  IF NOT FOUND OR v_promo.promo_type <> 'REWARD' THEN
    RAISE EXCEPTION 'Reward not found' USING ERRCODE = 'LY001';
  END IF;
  IF NOT v_promo.is_active THEN
    RAISE EXCEPTION 'Reward is no longer available' USING ERRCODE = 'LY002';
  END IF;
  IF v_promo.start_date IS NOT NULL AND v_promo.start_date > now() THEN
    RAISE EXCEPTION 'Reward is not available yet' USING ERRCODE = 'LY003';
  END IF;
  IF v_promo.end_date IS NOT NULL AND v_promo.end_date < now() THEN
    RAISE EXCEPTION 'Reward has expired' USING ERRCODE = 'LY004';
  END IF;
  IF v_promo.points_cost IS NULL OR v_promo.points_cost <= 0 THEN
    RAISE EXCEPTION 'Reward has no valid points cost' USING ERRCODE = 'LY008';
  END IF;

  -- Tier ranking is sort_order (the explicit admin-controlled order), not
  -- threshold. No current tier fails any tier requirement.
  IF v_promo.min_tier_id IS NOT NULL THEN
    SELECT sort_order INTO v_req_sort
    FROM loyalty_tiers WHERE id = v_promo.min_tier_id;

    SELECT lt.sort_order INTO v_user_sort
    FROM profiles p
    JOIN loyalty_tiers lt ON lt.id = p.current_tier_id
    WHERE p.id = p_uid;

    IF v_user_sort IS NULL OR v_req_sort IS NULL OR v_user_sort < v_req_sort THEN
      RAISE EXCEPTION 'Your tier does not unlock this reward' USING ERRCODE = 'LY005';
    END IF;
  END IF;

  SELECT used_at INTO v_prior_used
  FROM unlocked_rewards
  WHERE user_id = p_uid AND promotion_id = p_promotion_id;
  v_prior_exists := FOUND;

  IF v_prior_used IS NOT NULL THEN
    RAISE EXCEPTION 'Reward already redeemed' USING ERRCODE = 'LY007';
  END IF;

  IF v_prior_exists THEN
    -- An unused row means the legacy /api/rewards/unlock flow already charged
    -- for this reward. Consume it, but do not charge a second time.
    v_charged := 0;
    SELECT loyalty_points INTO v_balance FROM profiles WHERE id = p_uid;
  ELSE
    v_charged := v_promo.points_cost;
    -- The balance condition lives inside redeem_loyalty_points' UPDATE, so two
    -- concurrent redemptions cannot both spend the same points.
    SELECT redeem_loyalty_points(p_uid, v_charged) INTO v_balance;
    IF v_balance IS NULL THEN
      RAISE EXCEPTION 'Not enough points for this reward' USING ERRCODE = 'LY006';
    END IF;
  END IF;

  -- applied_value snapshots the benefit as it was at redemption, so later admin
  -- edits to the promo do not rewrite historical records.
  INSERT INTO unlocked_rewards (user_id, promotion_id, used_at, order_id, applied_value)
  VALUES (p_uid, p_promotion_id, now(), p_order_id, v_promo.reward_config)
  ON CONFLICT (user_id, promotion_id) DO UPDATE
  SET used_at       = now(),
      order_id      = p_order_id,
      applied_value = v_promo.reward_config;

  INSERT INTO loyalty_transactions (user_id, order_id, points, type, note)
  VALUES (p_uid, p_order_id, -v_charged, 'reward_redeem',
          COALESCE(v_promo.code, 'Reward ' || p_promotion_id::text));

  RETURN jsonb_build_object(
    'promotion_id',     v_promo.id,
    'code',             v_promo.code,
    'discount_type',    v_promo.discount_type,
    'discount_value',   v_promo.discount_value,
    'min_order_amount', v_promo.min_order_amount,
    'reward_config',    v_promo.reward_config,
    'points_spent',     v_charged,
    'new_balance',      v_balance
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.set_updated_at()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SET search_path TO 'public'
  AS $function$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$function$;

ALTER TABLE public.staff_permissions DROP CONSTRAINT IF EXISTS staff_permissions_role_check;
ALTER TABLE public.staff_permissions
  ADD CONSTRAINT staff_permissions_role_check CHECK ((role = ANY (ARRAY['owner'::text, 'admin'::text, 'manager'::text, 'kitchen'::text, 'driver'::text, 'staff'::text])));

ALTER TABLE public.staff_permissions DROP CONSTRAINT IF EXISTS staff_permissions_user_id_fkey;
-- Links to deleted auth users would block the FK; the staff row itself is kept (matched by email).
UPDATE public.staff_permissions sp SET user_id = NULL
WHERE sp.user_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = sp.user_id);
ALTER TABLE public.staff_permissions
  ADD CONSTRAINT staff_permissions_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS drivers_user_id_idx ON public.drivers USING btree (user_id);

DROP POLICY IF EXISTS "public can read categories" ON public.categories;
DROP POLICY IF EXISTS "service role full access on categories" ON public.categories;
DROP POLICY IF EXISTS "public_read_categories" ON public.categories;
DROP POLICY IF EXISTS "service_role_categories" ON public.categories;
CREATE POLICY "public_read_categories" ON public.categories FOR SELECT TO PUBLIC USING (true);
CREATE POLICY "service_role_categories" ON public.categories FOR ALL TO PUBLIC USING ((auth.role() = 'service_role'::text));

DROP POLICY IF EXISTS "staff_permissions_admin_write" ON public.staff_permissions;
DROP POLICY IF EXISTS "staff_permissions_self_read" ON public.staff_permissions;
CREATE POLICY "staff_permissions_admin_write" ON public.staff_permissions
  FOR ALL TO PUBLIC
  USING ((private.staff_permissions_get_caller_role() = ANY (ARRAY['owner'::text, 'admin'::text])))
  WITH CHECK ((private.staff_permissions_get_caller_role() = ANY (ARRAY['owner'::text, 'admin'::text])));
CREATE POLICY "staff_permissions_self_read" ON public.staff_permissions
  FOR SELECT TO PUBLIC
  USING ((email = (( SELECT users.email FROM auth.users WHERE (users.id = auth.uid())))::text));
