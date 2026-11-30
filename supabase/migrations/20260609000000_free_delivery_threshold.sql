DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'delivery_zones') THEN
    ALTER TABLE delivery_zones ADD COLUMN IF NOT EXISTS free_delivery_threshold NUMERIC(6,2) NULL;
  END IF;
END $$;
