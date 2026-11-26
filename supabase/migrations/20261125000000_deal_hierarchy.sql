-- supabase/migrations/20261125000000_deal_hierarchy.sql
--
-- Deals v2: a two-level catalogue above purchasable deals.
--
--   deal_sections ──▶ deal_categories ──▶ deals
--
-- Only purchasable deals (type bundle / fixed_meal) take part in the hierarchy.
-- bogo and order_discount are automatic checkout rules: they get no section or
-- category and keep their own is_active flag.
--
-- deals.section_id is denormalised from the parent category so the storefront can
-- filter a whole section in one query. Triggers below keep it honest:
--   * a deal cannot name a category from a different section,
--   * a deal inherits section_id from its category on write,
--   * moving a category carries every child deal with it, in one statement.
--
-- Idempotent: every object is created with IF NOT EXISTS or dropped/recreated,
-- so a replay against an already-migrated database is a no-op.

-- ============================================================
-- 1. Tables
-- ============================================================

CREATE TABLE IF NOT EXISTS deal_sections (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  name        text        NOT NULL,
  slug        text        NOT NULL UNIQUE,
  image_url   text        NOT NULL,
  sort_order  integer     NOT NULL DEFAULT 0,
  is_active   boolean     NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS deal_categories (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  section_id  uuid        NOT NULL REFERENCES deal_sections(id) ON DELETE RESTRICT,
  name        text        NOT NULL,
  slug        text        NOT NULL,
  image_url   text        NOT NULL,
  sort_order  integer     NOT NULL DEFAULT 0,
  is_active   boolean     NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  -- Slugs are unique within a section, not across the catalogue: two sections
  -- can each have a "buckets" category.
  UNIQUE (section_id, slug)
);

CREATE INDEX IF NOT EXISTS deal_categories_section_sort_idx
  ON deal_categories (section_id, sort_order);

-- ============================================================
-- 2. deals: catalogue columns
-- ============================================================

ALTER TABLE deals
  ADD COLUMN IF NOT EXISTS section_id  uuid REFERENCES deal_sections(id)   ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS category_id uuid REFERENCES deal_categories(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS slug        text,
  ADD COLUMN IF NOT EXISTS description text,
  -- Display price, mirrored from config.price by the API on every save.
  -- deal-engine.ts and the cart read config.price; this column exists for
  -- catalogue rendering and sorting only.
  ADD COLUMN IF NOT EXISTS price       numeric(10,2),
  ADD COLUMN IF NOT EXISTS sort_order  integer NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS deals_category_sort_idx
  ON deals (category_id, sort_order);

CREATE INDEX IF NOT EXISTS deals_section_idx
  ON deals (section_id);

-- Slug uniqueness is scoped to the catalogue, and only priced deals carry one.
CREATE UNIQUE INDEX IF NOT EXISTS deals_category_slug_key
  ON deals (category_id, slug)
  WHERE category_id IS NOT NULL AND slug IS NOT NULL;

-- ============================================================
-- 3. updated_at triggers
-- ============================================================

DROP TRIGGER IF EXISTS trg_deal_sections_updated_at ON deal_sections;
CREATE TRIGGER trg_deal_sections_updated_at
  BEFORE UPDATE ON deal_sections
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_deal_categories_updated_at ON deal_categories;
CREATE TRIGGER trg_deal_categories_updated_at
  BEFORE UPDATE ON deal_categories
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- 4. Integrity triggers
-- ============================================================

-- A deal's section_id is never trusted from the request: it is copied from the
-- category. Writing a mismatched pair is an error rather than a silent rewrite,
-- so a bad API payload fails loudly instead of filing the deal in the wrong tab.
CREATE OR REPLACE FUNCTION deal_inherit_section_from_category()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  cat_section uuid;
BEGIN
  IF NEW.category_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT section_id INTO cat_section FROM deal_categories WHERE id = NEW.category_id;
  IF cat_section IS NULL THEN
    RAISE EXCEPTION 'deal % references unknown category %', coalesce(NEW.id::text, 'new'), NEW.category_id
      USING ERRCODE = 'foreign_key_violation';
  END IF;

  IF NEW.section_id IS NOT NULL AND NEW.section_id <> cat_section THEN
    RAISE EXCEPTION 'deal section % does not match category % section %',
      NEW.section_id, NEW.category_id, cat_section
      USING ERRCODE = 'check_violation';
  END IF;

  NEW.section_id := cat_section;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_deals_inherit_section ON deals;
CREATE TRIGGER trg_deals_inherit_section
  BEFORE INSERT OR UPDATE OF category_id, section_id ON deals
  FOR EACH ROW EXECUTE FUNCTION deal_inherit_section_from_category();

-- Moving a category to another section re-files every deal under it. The update
-- runs in the same statement as the move, so a failure leaves both tables as
-- they were; there is no window where a deal points at the old section.
CREATE OR REPLACE FUNCTION deal_category_move_cascade()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.section_id IS DISTINCT FROM OLD.section_id THEN
    UPDATE deals SET section_id = NEW.section_id WHERE category_id = NEW.id;
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_deal_categories_move_cascade ON deal_categories;
CREATE TRIGGER trg_deal_categories_move_cascade
  AFTER UPDATE OF section_id ON deal_categories
  FOR EACH ROW EXECUTE FUNCTION deal_category_move_cascade();

-- Purchasable deals must sit in the catalogue and carry artwork; automatic
-- rules must not. Enforced in the database so no route can file a deal badly.
--
-- NOT VALID on purpose: the six live bundles predate the catalogue and have no
-- section yet. NOT VALID still rejects every new INSERT and UPDATE, so nothing
-- can be created badly from here on; existing rows are left for the optional
-- seed/backfill script to place. Run
--   ALTER TABLE deals VALIDATE CONSTRAINT deals_catalog_fields_check;
-- once every bundle has been filed.
ALTER TABLE deals DROP CONSTRAINT IF EXISTS deals_catalog_fields_check;
ALTER TABLE deals ADD CONSTRAINT deals_catalog_fields_check CHECK (
  CASE
    WHEN type IN ('bundle', 'fixed_meal') THEN
      section_id IS NOT NULL AND category_id IS NOT NULL AND image_url IS NOT NULL
    ELSE
      section_id IS NULL AND category_id IS NULL
  END
) NOT VALID;

-- ============================================================
-- 5. Row level security
-- ============================================================

ALTER TABLE deal_sections   ENABLE ROW LEVEL SECURITY;
ALTER TABLE deal_categories ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "public can read active deal sections" ON deal_sections;
CREATE POLICY "public can read active deal sections"
  ON deal_sections FOR SELECT USING (is_active);

DROP POLICY IF EXISTS "service role full access on deal sections" ON deal_sections;
CREATE POLICY "service role full access on deal sections"
  ON deal_sections USING (auth.role() = 'service_role');

DROP POLICY IF EXISTS "public can read active deal categories" ON deal_categories;
CREATE POLICY "public can read active deal categories"
  ON deal_categories FOR SELECT USING (is_active);

DROP POLICY IF EXISTS "service role full access on deal categories" ON deal_categories;
CREATE POLICY "service role full access on deal categories"
  ON deal_categories USING (auth.role() = 'service_role');
