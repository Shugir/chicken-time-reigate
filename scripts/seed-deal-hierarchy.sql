-- scripts/seed-deal-hierarchy.sql
--
-- Optional sample catalogue for testing the section -> category -> deal UI.
-- This is NOT run automatically and is not wired into migrations.
--
--   npx supabase db query --file scripts/seed-deal-hierarchy.sql
--
-- Safe to re-run: every insert is keyed on slug with ON CONFLICT DO NOTHING, so
-- a second run changes nothing. Deals are seeded as placeholders  -  name, price
-- and an image  -  because the real slot configuration belongs to your menu. The
-- addressable item ids are left out on purpose; fill them in through the admin
-- slot builder, which also writes the config the cart and engine read.
--
-- Places a deal only when the (section, category) pair does not already hold a
-- deal with that slug, so it never overwrites real catalogue rows.

-- ============================================================
-- Sections
-- ============================================================
INSERT INTO deal_sections (name, slug, image_url, sort_order) VALUES
  ('Peri-Peri Chicken', 'peri-peri-chicken',  'https://images.unsplash.com/photo-1504674900247-0877df9cc836?w=800&q=80',  1),
  ('Meals for Sharing', 'meals-for-sharing',  'https://images.unsplash.com/photo-1567620832903-9fc6debc209f?w=800&q=80',  2)
ON CONFLICT (slug) DO NOTHING;

-- ============================================================
-- Categories
-- ============================================================
WITH pairs (section_slug, name, slug, sort_order) AS (
  VALUES
    ('peri-peri-chicken', 'SINGLE PLATTER',         'single-platter',          1),
    ('peri-peri-chicken', 'BURGER MEAL',            'burger-meal',             2),
    ('peri-peri-chicken', '5 STRIPS',               '5-strips',                3),
    ('peri-peri-chicken', 'CHICKEN PORTION',        'chicken-portion',         4),
    ('peri-peri-chicken', 'RICE WITH STRIPS/WINGS', 'rice-with-strips-wings',  5),
    ('peri-peri-chicken', 'MEGA PLATTER',           'mega-platter',            6),
    ('peri-peri-chicken', 'PERI WINGS',             'peri-wings',              7),
    ('peri-peri-chicken', 'STRIP IN PITTA',         'strip-in-pitta',          8),
    ('peri-peri-chicken', 'STRIP/WING SALAD',       'strip-wing-salad',        9),
    ('peri-peri-chicken', 'WRAP MEAL',              'wrap-meal',              10),
    ('peri-peri-chicken', 'WHOLE CHICKEN',          'whole-chicken',          11),
    ('meals-for-sharing', 'VARIETY BUCKETS',            'variety-buckets',            1),
    ('meals-for-sharing', 'SPICY/BBQ WINGS BUCKETS',    'spicy-bbq-wings-buckets',    2),
    ('meals-for-sharing', 'FIERY BUCKETS',              'fiery-buckets',              3),
    ('meals-for-sharing', 'BONELESS BUCKETS',           'boneless-buckets',           4),
    ('meals-for-sharing', 'SPECIAL BUCKETS',            'special-buckets',            5),
    ('meals-for-sharing', 'COMBO BUCKETS',              'combo-buckets',              6),
    ('meals-for-sharing', 'BARGAIN BUCKETS',            'bargain-buckets',            7)
)
INSERT INTO deal_categories (section_id, name, slug, image_url, sort_order)
SELECT s.id, p.name, p.slug, 'https://images.unsplash.com/photo-1568901346375-23c9450c58cd?w=800&q=80', p.sort_order
FROM pairs p
JOIN deal_sections s ON s.slug = p.section_slug
ON CONFLICT (section_id, slug) DO NOTHING;

-- ============================================================
-- Deals  -  one placeholder per catalogue entry, priced at 0.00
-- ============================================================
--
-- config is a valid empty bundle so the row satisfies the deal-engine shape;
-- the admin slot builder fills groups/price. price mirrors config.price.
--
WITH rows (section_slug, category_slug, name, slug, sort_order) AS (
  VALUES
    ('peri-peri-chicken', 'single-platter',         'SINGLE PLATTER',           'single-platter',          1),
    ('peri-peri-chicken', 'burger-meal',            'BURGER',                   'burger',                  1),
    ('peri-peri-chicken', '5-strips',               '5 STRIPS',                 '5-strips',                1),
    ('peri-peri-chicken', 'chicken-portion',        'QUARTER CHICKEN',          'quarter-chicken',         1),
    ('peri-peri-chicken', 'chicken-portion',        'HALF CHICKEN',             'half-chicken',            2),
    ('peri-peri-chicken', 'rice-with-strips-wings', 'RICE WITH STRIPS',         'rice-with-strips',        1),
    ('peri-peri-chicken', 'rice-with-strips-wings', 'RICE WITH WINGS',          'rice-with-wings',         2),
    ('peri-peri-chicken', 'mega-platter',           'MEGA PLATTER',             'mega-platter',            1),
    ('peri-peri-chicken', 'peri-wings',             '6 WINGS',                  '6-wings',                 1),
    ('peri-peri-chicken', 'peri-wings',             '10 WINGS',                 '10-wings',                2),
    ('peri-peri-chicken', 'strip-in-pitta',         'STRIP IN PITTA',           'strip-in-pitta',          1),
    ('peri-peri-chicken', 'strip-wing-salad',       'STRIP SALAD',              'strip-salad',             1),
    ('peri-peri-chicken', 'strip-wing-salad',       'WINGS SALAD',              'wings-salad',             2),
    ('peri-peri-chicken', 'wrap-meal',              'WRAP',                     'wrap',                    1),
    ('peri-peri-chicken', 'whole-chicken',          'WHOLE CHICKEN',            'whole-chicken',           1),
    ('meals-for-sharing', 'variety-buckets',        'VARIETY BUCKETS',          'variety-buckets',         1),
    ('meals-for-sharing', 'spicy-bbq-wings-buckets', '10 WINGS BUCKETS',        '10-wings-buckets',        1),
    ('meals-for-sharing', 'spicy-bbq-wings-buckets', '20 WINGS BUCKETS',        '20-wings-buckets',        2),
    ('meals-for-sharing', 'spicy-bbq-wings-buckets', '10 BBQ WINGS BUCKETS',    '10-bbq-wings-buckets',    3),
    ('meals-for-sharing', 'spicy-bbq-wings-buckets', '20 BBQ WINGS BUCKETS',    '20-bbq-wings-buckets',    4),
    ('meals-for-sharing', 'fiery-buckets',          'FIERY BUCKETS',            'fiery-buckets',           1),
    ('meals-for-sharing', 'boneless-buckets',       'BONELESS BUCKET REGULAR',  'boneless-bucket-regular', 1),
    ('meals-for-sharing', 'boneless-buckets',       'BONELESS BUCKET LARGE',    'boneless-bucket-large',   2),
    ('meals-for-sharing', 'special-buckets',        'SPECIAL BUCKET 6PCS',      'special-bucket-6pcs',     1),
    ('meals-for-sharing', 'special-buckets',        'SPECIAL BUCKET 8PCS',      'special-bucket-8pcs',     2),
    ('meals-for-sharing', 'combo-buckets',          'COMBO BUCKET',             'combo-bucket',            1),
    ('meals-for-sharing', 'bargain-buckets',        'BARGAIN BUCKET 4 + 2',     'bargain-bucket-4-2',      1),
    ('meals-for-sharing', 'bargain-buckets',        'BARGAIN BUCKET 6 + 3',     'bargain-bucket-6-3',      2),
    ('meals-for-sharing', 'bargain-buckets',        'BARGAIN BUCKET 8 + 4',     'bargain-bucket-8-4',      3),
    ('meals-for-sharing', 'bargain-buckets',        'BARGAIN BUCKET 10 + 4',    'bargain-bucket-10-4',     4),
    ('meals-for-sharing', 'bargain-buckets',        'BARGAIN BUCKET 12 + 5',    'bargain-bucket-12-5',     5)
)
INSERT INTO deals (type, name, slug, description, price, image_url, config, section_id, category_id, sort_order)
SELECT
  'bundle',
  r.name,
  r.slug,
  'Sample catalogue entry - set the slots and price in the admin deal builder.',
  0.00,
  'https://images.unsplash.com/photo-1576107232684-1279f390859f?w=800&q=80',
  '{"groups": [], "price": 0, "price_type": "fixed"}'::jsonb,
  c.section_id,
  c.id,
  r.sort_order
FROM rows r
JOIN deal_sections s   ON s.slug = r.section_slug
JOIN deal_categories c ON c.section_id = s.id AND c.slug = r.category_slug
-- The unique index is partial (only catalogue deals carry a slug), so the
-- predicate has to be repeated here or Postgres cannot match it.
ON CONFLICT (category_id, slug) WHERE category_id IS NOT NULL AND slug IS NOT NULL DO NOTHING;
