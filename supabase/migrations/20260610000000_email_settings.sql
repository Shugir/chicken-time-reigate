DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'store_settings') THEN
    ALTER TABLE store_settings
      ADD COLUMN IF NOT EXISTS email_sender_name    TEXT NOT NULL DEFAULT 'Restaurant Orders',
      ADD COLUMN IF NOT EXISTS email_sender_address TEXT;
  END IF;
END $$;
