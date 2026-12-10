-- Marketing Tools: social links, WhatsApp click-to-chat, TikTok pixel, share
-- preview, per-page SEO copy, AI-crawler switches and a managed FAQ table.
--
-- ADDITIVE ONLY. marketing_settings (20261127000000_marketing_seo.sql) is
-- extended with ADD COLUMN IF NOT EXISTS; no existing column is dropped,
-- renamed or retyped, and CHECK constraints apply to the new columns only.
--
-- Reuse mapping (do not add duplicates of these):
--   google_site_verification -> gsc_verification
--   og_image_url             -> default_og_image_url
--   cuisine_types            -> serves_cuisine
--   price_range              -> price_range (existing default kept)
--   ga4_measurement_id, meta_pixel_id, updated_at already exist.
--
-- The five social URL columns and same_as describe the same profiles. The admin
-- API keeps them in sync (lib/marketing-settings.ts syncSameAs); this migration
-- backfills the columns from same_as once.
--
-- The existing public SELECT policy on marketing_settings stays: every field is
-- storefront-safe (public profile links, public tracking IDs, page copy).
--
-- Idempotent: safe to replay.

ALTER TABLE marketing_settings
  ADD COLUMN IF NOT EXISTS facebook_url           text,
  ADD COLUMN IF NOT EXISTS instagram_url          text,
  ADD COLUMN IF NOT EXISTS tiktok_url             text,
  ADD COLUMN IF NOT EXISTS x_url                  text,
  ADD COLUMN IF NOT EXISTS youtube_url            text,
  ADD COLUMN IF NOT EXISTS whatsapp_enabled       boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS whatsapp_number        text,
  ADD COLUMN IF NOT EXISTS whatsapp_message       text,
  ADD COLUMN IF NOT EXISTS whatsapp_show_floating boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS tiktok_pixel_id        text,
  ADD COLUMN IF NOT EXISTS og_title               text,
  ADD COLUMN IF NOT EXISTS og_description         text,
  ADD COLUMN IF NOT EXISTS seo_home_title         text,
  ADD COLUMN IF NOT EXISTS seo_home_description   text,
  ADD COLUMN IF NOT EXISTS seo_menu_title         text,
  ADD COLUMN IF NOT EXISTS seo_menu_description   text,
  ADD COLUMN IF NOT EXISTS seo_deals_title        text,
  ADD COLUMN IF NOT EXISTS seo_deals_description  text,
  ADD COLUMN IF NOT EXISTS business_summary       text,
  ADD COLUMN IF NOT EXISTS service_areas          text,
  ADD COLUMN IF NOT EXISTS allow_ai_search_bots   boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS allow_ai_training_bots boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS llms_txt_enabled       boolean NOT NULL DEFAULT true;

-- Backfill the social columns from same_as before the CHECKs go on: first
-- https:// entry whose host is the platform (or a subdomain of it) wins.
CREATE OR REPLACE FUNCTION pg_temp.first_social(entries jsonb, hosts text[])
RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT e.url
  FROM jsonb_array_elements_text(
         CASE WHEN jsonb_typeof(entries) = 'array' THEN entries ELSE '[]'::jsonb END
       ) WITH ORDINALITY AS e(url, n)
  WHERE length(e.url) <= 300
    AND e.url ~ '^https://[^/?#@:\s]+(/[^\s"''<>]*)?$'
    AND EXISTS (
      SELECT 1 FROM unnest(hosts) AS h
      WHERE lower(substring(e.url FROM '^https://([^/?#]+)')) = h
         OR lower(substring(e.url FROM '^https://([^/?#]+)')) LIKE '%.' || h
    )
  ORDER BY e.n
  LIMIT 1
$$;

UPDATE marketing_settings SET
  facebook_url  = COALESCE(facebook_url,  pg_temp.first_social(same_as, ARRAY['facebook.com', 'fb.com'])),
  instagram_url = COALESCE(instagram_url, pg_temp.first_social(same_as, ARRAY['instagram.com'])),
  tiktok_url    = COALESCE(tiktok_url,    pg_temp.first_social(same_as, ARRAY['tiktok.com'])),
  x_url         = COALESCE(x_url,         pg_temp.first_social(same_as, ARRAY['x.com', 'twitter.com'])),
  youtube_url   = COALESCE(youtube_url,   pg_temp.first_social(same_as, ARRAY['youtube.com', 'youtu.be']))
WHERE facebook_url IS NULL OR instagram_url IS NULL OR tiktok_url IS NULL
   OR x_url IS NULL OR youtube_url IS NULL;

-- Defence in depth on the new columns only. The API validates more strictly
-- (exact platform hosts); these stop anything that is not https or is oversized.
ALTER TABLE marketing_settings DROP CONSTRAINT IF EXISTS marketing_settings_facebook_url_chk;
ALTER TABLE marketing_settings ADD  CONSTRAINT marketing_settings_facebook_url_chk
  CHECK (facebook_url IS NULL OR (facebook_url ~ '^https://' AND length(facebook_url) <= 300));
ALTER TABLE marketing_settings DROP CONSTRAINT IF EXISTS marketing_settings_instagram_url_chk;
ALTER TABLE marketing_settings ADD  CONSTRAINT marketing_settings_instagram_url_chk
  CHECK (instagram_url IS NULL OR (instagram_url ~ '^https://' AND length(instagram_url) <= 300));
ALTER TABLE marketing_settings DROP CONSTRAINT IF EXISTS marketing_settings_tiktok_url_chk;
ALTER TABLE marketing_settings ADD  CONSTRAINT marketing_settings_tiktok_url_chk
  CHECK (tiktok_url IS NULL OR (tiktok_url ~ '^https://' AND length(tiktok_url) <= 300));
ALTER TABLE marketing_settings DROP CONSTRAINT IF EXISTS marketing_settings_x_url_chk;
ALTER TABLE marketing_settings ADD  CONSTRAINT marketing_settings_x_url_chk
  CHECK (x_url IS NULL OR (x_url ~ '^https://' AND length(x_url) <= 300));
ALTER TABLE marketing_settings DROP CONSTRAINT IF EXISTS marketing_settings_youtube_url_chk;
ALTER TABLE marketing_settings ADD  CONSTRAINT marketing_settings_youtube_url_chk
  CHECK (youtube_url IS NULL OR (youtube_url ~ '^https://' AND length(youtube_url) <= 300));
ALTER TABLE marketing_settings DROP CONSTRAINT IF EXISTS marketing_settings_whatsapp_number_chk;
ALTER TABLE marketing_settings ADD  CONSTRAINT marketing_settings_whatsapp_number_chk
  CHECK (whatsapp_number IS NULL OR whatsapp_number ~ '^[0-9]{10,15}$');
ALTER TABLE marketing_settings DROP CONSTRAINT IF EXISTS marketing_settings_tiktok_pixel_id_chk;
ALTER TABLE marketing_settings ADD  CONSTRAINT marketing_settings_tiktok_pixel_id_chk
  CHECK (tiktok_pixel_id IS NULL OR tiktok_pixel_id ~ '^[A-Z0-9]{16,24}$');

-- Managed FAQ entries (AEO). Not seeded: the faq jsonb on marketing_settings
-- stays the live source until the admin switches over.
CREATE TABLE IF NOT EXISTS marketing_faqs (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  question     text NOT NULL,
  answer       text NOT NULL,
  sort_order   integer NOT NULL DEFAULT 0,
  is_published boolean NOT NULL DEFAULT true,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS marketing_faqs_published_sort_idx
  ON marketing_faqs (is_published, sort_order);

-- set_updated_at() is created by the deals hierarchy migration.
DROP TRIGGER IF EXISTS trg_marketing_faqs_updated_at ON marketing_faqs;
CREATE TRIGGER trg_marketing_faqs_updated_at
  BEFORE UPDATE ON marketing_faqs
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE marketing_faqs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "public can read published faqs" ON marketing_faqs;
CREATE POLICY "public can read published faqs"
  ON marketing_faqs FOR SELECT USING (is_published);

-- Writes go through the admin API with the service role, which bypasses RLS.
-- No public write policy exists on purpose.
