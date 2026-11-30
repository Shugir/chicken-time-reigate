-- Sign-up now collects a phone number and, optionally, a delivery address. Both have to
-- survive to the first checkout, and they have to survive it whether the account is
-- confirmed immediately or the customer clicks a link in an email minutes later.
--
-- Doing the work in the auth.users trigger is what makes both flows identical: the row is
-- written once, at the same moment, whichever way the user arrives.
--
-- The address insert is guarded so a malformed or missing address can never fail a
-- sign-up: the profile must still be created, and a broken address must not cost the
-- customer their account. Everything is NULLIF/BTRIM'd, and the address block has its own
-- exception handler as a second line of defence.
--
-- Safe to re-run: the function is replaced, the trigger is recreated, and the profile
-- insert remains ON CONFLICT DO NOTHING.

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_full_name text := NULLIF(BTRIM(COALESCE(NEW.raw_user_meta_data ->> 'full_name', NEW.raw_user_meta_data ->> 'name')), '');
  v_phone     text := NULLIF(BTRIM(NEW.raw_user_meta_data ->> 'phone'), '');
  v_line1     text := NULLIF(BTRIM(NEW.raw_user_meta_data ->> 'address_line1'), '');
  v_city      text := NULLIF(BTRIM(NEW.raw_user_meta_data ->> 'city'), '');
  v_postcode  text := UPPER(REPLACE(BTRIM(COALESCE(NEW.raw_user_meta_data ->> 'postcode', '')), ' ', ''));
BEGIN
  INSERT INTO public.profiles (id, full_name, phone)
  VALUES (NEW.id, v_full_name, v_phone)
  ON CONFLICT (id) DO NOTHING;

  -- Only when the customer actually gave a usable address. Otherwise they add one later.
  BEGIN
    -- A postcode has to be at least five characters before it can be split into the two
    -- blocks ("RH2" + "9AE"); anything shorter is refused here rather than stored.
    IF v_line1 IS NOT NULL AND v_city IS NOT NULL AND v_postcode IS NOT NULL AND length(v_postcode) >= 5 THEN
      INSERT INTO public.customer_addresses (
        user_id, label, recipient_name, phone,
        address_line1, address_line2, city, county, postcode, is_default
      ) VALUES (
        NEW.id,
        COALESCE(NULLIF(BTRIM(NEW.raw_user_meta_data ->> 'label'), ''), 'Home'),
        v_full_name,
        v_phone,
        v_line1,
        NULLIF(BTRIM(NEW.raw_user_meta_data ->> 'address_line2'), ''),
        v_city,
        NULLIF(BTRIM(NEW.raw_user_meta_data ->> 'county'), ''),
        -- "RH29AE" -> "RH2 9AE": the inward code is always the last three characters.
        left(v_postcode, length(v_postcode) - 3) || ' ' || right(v_postcode, 3),
        TRUE
      );
    END IF;
  EXCEPTION WHEN OTHERS THEN
    -- A bad address must never stop the account being created.
    NULL;
  END;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();
