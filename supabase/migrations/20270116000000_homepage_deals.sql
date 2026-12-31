-- The deals row on the homepage, chosen in Design Page > HomePage. Additive.
-- To undo: drop the three columns; the homepage then has no deals row.
ALTER TABLE public.homepage_settings
  ADD COLUMN IF NOT EXISTS deals_mode text NOT NULL DEFAULT 'auto'
    CHECK (deals_mode IN ('off', 'auto', 'deals', 'categories')),
  -- In the order shown.
  ADD COLUMN IF NOT EXISTS deal_ids uuid[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS deal_category_ids uuid[] NOT NULL DEFAULT '{}';
