# Cart totals, packing view, kitchen alarms

Rollback checkpoint: `efb9c2d7` (local master, nothing pushed).

## Constraints
- Storefront layout/theme untouched. Storefront edits limited to `CartDrawer` + shared pricing.
- `/api/checkout` `items[]` shape unchanged (extra `deal_id` field only, spread-preserved).
- Local Supabase only (`127.0.0.1:54321`).

## Task 1 — CartDrawer
- [ ] `linePrice(entry)` in `components/Cart/totals.ts` = `lineUnitPrice(menuItem, entry) × qty`; deal = `deal.price × qty`.
- [ ] `cartPricing(cart, items, dealSaving)` → `{ itemsValue, saving, total }` with `saving` clamped to `[0, itemsValue]`.
- [ ] Drawer rows: standalone price right-aligned in the same slot as deal rows, `tabular-nums`.
- [ ] Summary: `Subtotal` (deal net) + green saving badge + `Total` — mirrors `/checkout`.

## Task 2 — Packing view
- [ ] Persist `deal_id` per `order_items` row from `/api/checkout` (column already exists).
- [ ] `lib/orders/packing-view.ts` + tests: deals[] / individuals[], grouping, customisations, legacy fallback.
- [ ] Apply to `/kitchen` cards, dispatch card + pickup-ready, `KitchenTicket`, `CustomerReceipt`.

## Task 3 — Alarms
- [ ] `lib/kitchen/alerts.ts`: two sound profiles + loop/stop state machine (pure) + Web Audio player.
- [ ] `/kitchen`: repeating INCOMING loop while `pending_approval` exists; one-shot differentiated PREPARING chime.
