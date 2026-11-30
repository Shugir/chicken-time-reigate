-- The price one deal box was sold at, carried onto its order_items rows.
--
-- A deal is stored as one row per unit at menu price, so once an order exists nothing
-- records what the box actually cost. applied_deals holds what the matcher found across
-- the whole flat unit list, which can be a different (and much larger) deal than the one
-- the customer built — that is how one order's saving read £86.26 for eight chicken
-- meals that are worth £55.84. With this column a receipt can print the box's own
-- "worth vs paid" saving instead of asking the engine to re-price history.
--
-- Nullable with no default: every existing row stays NULL and legacy orders keep
-- printing exactly as they did. Additive only — no column is renamed or dropped.

ALTER TABLE public.order_items
  ADD COLUMN IF NOT EXISTS deal_unit_price numeric(10, 2);

COMMENT ON COLUMN public.order_items.deal_unit_price IS
  'Price of one deal box this row was expanded from. NULL on standalone rows and on orders placed before this column existed.';
