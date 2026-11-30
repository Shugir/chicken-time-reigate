-- Link drivers table to auth users so a driver can log in and see their own deliveries
-- (drivers table is created later in 20260617_fleet.sql; guard so this is a no-op
--  until then, and add the column there as well)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'drivers') THEN
    ALTER TABLE drivers ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL;
    CREATE INDEX IF NOT EXISTS drivers_user_id_idx ON drivers(user_id);
  END IF;
END $$;
