-- The customer's address book: the addresses they can send food to without retyping
-- them every time. Nothing until now stored more than a single free-text `address`
-- string on `profiles`, so a returning customer had one address at best and no idea
-- which one it was.
--
-- Additive only. `profiles` is untouched: its `full_name` and `phone` stay the contact
-- of record, and `address` is left alone so nothing that reads it changes behaviour.
--
-- Ownership is enforced by RLS, not just by the routes: every policy is
-- `auth.uid() = user_id`, so a signed-in customer can only ever see or change their own
-- rows even if a route forgot a check. The routes re-check as well, and return 404 for
-- someone else's address rather than confirming it exists.

CREATE TABLE IF NOT EXISTS public.customer_addresses (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id           uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  label             text NOT NULL DEFAULT 'Home',
  -- Who to hand the food to, when it is not the account holder.
  recipient_name    text,
  phone             text,
  address_line1     text NOT NULL,
  address_line2     text,
  city              text NOT NULL,
  county            text,
  postcode          text NOT NULL,
  delivery_notes    text,
  is_default        boolean NOT NULL DEFAULT false,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT customer_addresses_label_len CHECK (char_length(label) <= 40),
  CONSTRAINT customer_addresses_line1_len CHECK (char_length(address_line1) <= 120),
  CONSTRAINT customer_addresses_city_len  CHECK (char_length(city) <= 120)
);

-- At most one default per customer, enforced by the database rather than by hoping every
-- writer remembers to clear the old one first.
CREATE UNIQUE INDEX IF NOT EXISTS customer_addresses_one_default_per_user
  ON public.customer_addresses (user_id)
  WHERE is_default;

-- The two reads the app makes: this customer's book in display order, and the same
-- street + postcode looked up for dedupe on checkout.
CREATE INDEX IF NOT EXISTS customer_addresses_user_updated
  ON public.customer_addresses (user_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS customer_addresses_user_postcode
  ON public.customer_addresses (user_id, postcode);

-- Keep updated_at honest whether the write comes from the app or from SQL.
CREATE OR REPLACE FUNCTION public.touch_customer_address_updated_at()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_customer_addresses_updated_at ON public.customer_addresses;
CREATE TRIGGER trg_customer_addresses_updated_at
  BEFORE UPDATE ON public.customer_addresses
  FOR EACH ROW EXECUTE FUNCTION public.touch_customer_address_updated_at();

ALTER TABLE public.customer_addresses ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "customer_addresses: select own" ON public.customer_addresses;
CREATE POLICY "customer_addresses: select own"
  ON public.customer_addresses FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "customer_addresses: insert own" ON public.customer_addresses;
CREATE POLICY "customer_addresses: insert own"
  ON public.customer_addresses FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "customer_addresses: update own" ON public.customer_addresses;
CREATE POLICY "customer_addresses: update own"
  ON public.customer_addresses FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "customer_addresses: delete own" ON public.customer_addresses;
CREATE POLICY "customer_addresses: delete own"
  ON public.customer_addresses FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);

COMMENT ON TABLE public.customer_addresses IS
  'Saved delivery addresses, one row per address per customer. RLS restricts every operation to auth.uid() = user_id.';
