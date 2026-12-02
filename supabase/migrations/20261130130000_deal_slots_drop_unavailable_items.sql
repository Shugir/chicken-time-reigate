-- Take out-of-stock products out of every bundle slot's allowed list.
--
-- A slot lists the products it accepts by id. When one of those products is marked
-- unavailable the builder correctly stops rendering it, but the id stayed in the slot,
-- so the slot still looked like a choice the customer could make: "5 STRIPS" offered a
-- Drinks slot of two bottles where only one was sellable, and "QUARTER CHICKEN" the
-- same. The picker is fixed in code (a hidden product no longer counts as an option), and
-- this removes the dead ids so the stored deal says what it really sells.
--
-- Idempotent and safe to re-run: it only ever removes ids of unavailable products, and
-- the remaining ids and every price are left untouched. Category-only slots carry no ids
-- and are not touched. If a slot would be left with no ids at all, it is left as it was
-- rather than silently emptied — that needs a human decision about the deal.

UPDATE public.deals d
SET config = jsonb_set(
  d.config,
  '{groups}',
  (
    SELECT jsonb_agg(
      CASE
        WHEN g ? 'item_ids' AND jsonb_array_length(g->'item_ids') > 0
             AND jsonb_array_length(
               COALESCE(
                 (SELECT jsonb_agg(e)
                  FROM jsonb_array_elements(g->'item_ids') e
                  WHERE NOT EXISTS (
                    SELECT 1 FROM public.menu_items m
                    WHERE m.id = (e #>> '{}')::uuid AND m.is_available = false
                  )),
                 '[]'::jsonb
               )
             ) > 0
        THEN jsonb_set(g, '{item_ids}', (
          SELECT COALESCE(jsonb_agg(e), '[]'::jsonb)
          FROM jsonb_array_elements(g->'item_ids') e
          WHERE NOT EXISTS (
            SELECT 1 FROM public.menu_items m
            WHERE m.id = (e #>> '{}')::uuid AND m.is_available = false
          )
        ))
        ELSE g
      END
    )
    FROM jsonb_array_elements(d.config->'groups') g
  )
)
WHERE d.type = 'bundle'
  AND d.config ? 'groups'
  AND jsonb_typeof(d.config->'groups') = 'array'
  -- deals_catalog_fields_check (20261125000000) is NOT VALID, so bundles not yet filed
  -- into a section/category still exist, and any UPDATE to them is rejected. Skip them;
  -- they get cleaned up once filed. Without this a fresh `supabase db reset` fails here.
  AND d.section_id IS NOT NULL
  AND d.category_id IS NOT NULL
  AND d.image_url IS NOT NULL;
