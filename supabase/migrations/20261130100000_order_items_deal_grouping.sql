-- Deal membership per order line, so the kitchen, dispatch board, thermal ticket and
-- customer receipt can show each deal box with its own contents instead of a flat list.
--
-- deal_id      the deal the row belongs to (NULL on standalone rows and on every
--              order placed before this migration — those fall back to a flat list)
-- deal_instance which box of that deal within the order (1, 2, ...), so two boxes
--              customised differently stay identifiable and never merge
--
-- No FK to deals: a deal can be deleted or rewritten while its orders must keep
-- printing exactly what the customer bought. Both columns are nullable, so existing
-- rows and every existing insert keep working untouched.
ALTER TABLE order_items
  ADD COLUMN IF NOT EXISTS deal_id       UUID,
  ADD COLUMN IF NOT EXISTS deal_instance INTEGER;

-- The packing views group by deal within one order, and receipts read a whole order
-- at a time; this index keeps that lookup off a sequential scan as order_items grows.
CREATE INDEX IF NOT EXISTS order_items_order_deal_idx
  ON order_items (order_id, deal_id)
  WHERE deal_id IS NOT NULL;

COMMENT ON COLUMN order_items.deal_id IS
  'Deal this line belongs to; NULL for standalone items and orders placed before deal grouping.';
COMMENT ON COLUMN order_items.deal_instance IS
  'Which box of the deal within the order, so differently customised boxes stay distinct.';
