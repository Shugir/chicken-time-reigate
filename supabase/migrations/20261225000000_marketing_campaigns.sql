-- AI Campaign Studio: one row per shareable campaign link (/c/<slug>).
-- Additive only: a new table, no change to any existing table.

CREATE TABLE IF NOT EXISTS marketing_campaigns (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug            text NOT NULL UNIQUE
                  CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND char_length(slug) BETWEEN 3 AND 80),
  name            text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  target_path     text NOT NULL
                  CHECK (
                    target_path IN ('/', '/deals', '/order')
                    OR target_path ~ '^/deals/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
                  ),
  deal_id         uuid NULL,
  menu_item_id    uuid NULL,
  platform        text NOT NULL
                  CHECK (platform IN ('facebook', 'instagram', 'tiktok', 'x', 'youtube', 'whatsapp', 'multi')),
  utm_campaign    text NOT NULL CHECK (utm_campaign ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  og_title        text NOT NULL CHECK (char_length(og_title) BETWEEN 1 AND 90),
  og_description  text NOT NULL CHECK (char_length(og_description) BETWEEN 1 AND 200),
  image_url       text NULL CHECK (image_url IS NULL OR image_url ~ '^https://'),
  generated_copy  jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS marketing_campaigns_created_at_idx ON marketing_campaigns (created_at DESC);

DROP TRIGGER IF EXISTS marketing_campaigns_updated_at ON marketing_campaigns;
CREATE TRIGGER marketing_campaigns_updated_at
  BEFORE UPDATE ON marketing_campaigns
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Public read so /c/<slug> renders its share card for anyone (and any crawler).
-- No insert/update/delete policy: writes go only through the admin API with the service role.
ALTER TABLE marketing_campaigns ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS marketing_campaigns_public_read ON marketing_campaigns;
CREATE POLICY marketing_campaigns_public_read ON marketing_campaigns
  FOR SELECT TO anon, authenticated USING (true);
