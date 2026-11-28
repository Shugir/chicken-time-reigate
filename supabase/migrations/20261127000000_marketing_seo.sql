-- Marketing, SEO, AEO and GEO settings.
--
-- A singleton table alongside store_settings rather than more columns on it:
-- store_settings is read by the public header, footer and sign-in page on every
-- request, so the growing FAQ payload and the tracking IDs do not belong there.
--
-- business_hours is deliberately NOT duplicated here. Opening hours live in
-- store_settings and are the single source of truth for the storefront, the
-- open/closed check and the Restaurant JSON-LD.
--
-- Idempotent: every object uses IF NOT EXISTS or DROP ... CREATE, so a replay
-- against an already-migrated database is a no-op.

CREATE TABLE IF NOT EXISTS marketing_settings (
  id                     int PRIMARY KEY DEFAULT 1,
  CONSTRAINT marketing_settings_single_row CHECK (id = 1),

  -- Business identity (AEO). Blank fields fall back to store_settings.
  legal_name             text,
  street_address         text,
  address_locality       text DEFAULT 'Reigate',
  address_region         text DEFAULT 'Surrey',
  postal_code            text,
  address_country        text DEFAULT 'GB',
  latitude               numeric(9,6),
  longitude              numeric(9,6),
  phone                  text,
  email                  text,
  price_range            text DEFAULT '££',
  serves_cuisine         text[] DEFAULT ARRAY['Fried Chicken', 'Burgers', 'Fast Food']::text[],
  menu_path              text DEFAULT '/order',
  same_as                jsonb NOT NULL DEFAULT '[]'::jsonb,

  -- AEO: [{"question": "...", "answer": "..."}]. Rendered visibly on /contact
  -- and as FAQPage JSON-LD on that same page. Empty array renders neither.
  faq                    jsonb NOT NULL DEFAULT '[]'::jsonb,

  -- SEO overrides keyed by route path:
  --   {"/deals": {"title": "", "description": "", "ogImage": ""}}
  -- An empty string means "not overridden", so the UI can tell blank from absent.
  seo_overrides          jsonb NOT NULL DEFAULT '{}'::jsonb,
  default_og_image_url   text,
  robots_extra_disallow  jsonb NOT NULL DEFAULT '[]'::jsonb,

  -- Optional analytics. Every one nullable: while empty, no script loads and
  -- the cookie consent banner does not render.
  gsc_verification       text,
  ga4_measurement_id     text,
  gtm_container_id       text,
  meta_pixel_id          text,

  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now()
);

INSERT INTO marketing_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

-- set_updated_at() is created by the deals hierarchy migration.
DROP TRIGGER IF EXISTS trg_marketing_settings_updated_at ON marketing_settings;
CREATE TRIGGER trg_marketing_settings_updated_at
  BEFORE UPDATE ON marketing_settings
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE marketing_settings ENABLE ROW LEVEL SECURITY;

-- Server components read this anonymously to render JSON-LD and metadata.
DROP POLICY IF EXISTS "public can read marketing settings" ON marketing_settings;
CREATE POLICY "public can read marketing settings"
  ON marketing_settings FOR SELECT USING (true);

-- Writes go through /api/admin/marketing using the service role, which bypasses
-- RLS. No public write policy exists on purpose.
