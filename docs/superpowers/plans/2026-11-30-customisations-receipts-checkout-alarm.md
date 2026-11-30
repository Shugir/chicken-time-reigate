# Plan — customisations, receipts, checkout cap, alarm

Rollback: `e064799b`. Local only, never push.

## Diagnosed root causes (verified against source + live local data)

1. **Deal customisations.** `DealDetailClient` keeps per-unit free text in
   `selection.notes`, but `buildCheckoutPayload` emits `notes: u.selection.notes`
   — the lone unit's text lands on **every** row of that slot. `/api/checkout`
   then sets `deal_instance` per *deal line*, not per customisation shape, so
   every box of a deal merges and `CartDrawer.unitCounts` collapses the
   customised unit into the shared count. Customisations are preserved in the DB
   but never split out, merged or shown.
2. **Dispatch/Customer receipt.** `CustomerReceipt` ignores the packing view for
   its item list (`items.map(...)` → 43 flat rows on `#A47E27`) and its "Deal
   packs" block only renders when `applied_deals` is present — so a legacy order
   prints raw rows *and* no saving. `lib/printer.ts` is also still flat.
3. **Checkout cap.** One `qty: 1` row per deal unit reaches `priceCartLines`,
   whose `MAX_LINES = 50` counts **rows**, not cart lines. A 29-piece bucket
   alone is 29 rows.
4. **Alarm.** The `AudioContext` is a per-page `useRef`, so returning from
   `/admin/dispatch` mounts a fresh suspended context and the loop rings into
   nothing until a gesture.

## Steps (TDD: failing test first)

- [ ] `components/Cart/checkout-payload.ts` — compact identical uncustomised
      units into one row per shape, keeping `deal_id`/`deal_line`/`deal_instance`
      so a 29-piece bucket sends ~5 rows and customised units stay separate.
      Never put a lone unit's note on its siblings.
- [ ] `lib/pricing/cart-totals.ts` — one `dealSaving` used by the drawer,
      checkout pill and checkout summary row.
- [ ] `lib/checkout-pricing.ts` — cap logical cart lines and total units
      (50 lines / 250 units), not raw rows.
- [ ] `lib/orders/packing-view.ts` — a `deal_instance`-aware pack splitter and a
      receipt/ticket model used by every renderer.
- [ ] `CartDrawer` — red/green chips under each deal child, split `× 7` / `× 1`.
- [ ] `CustomerReceipt`, `KitchenTicket`, `lib/printer.ts`, dispatch — all read
      the shared view; legacy rows group and separate customised lines.
- [ ] `lib/kitchen/audio.ts` — module-level singleton context + global gesture
      unlock + banner fallback; kitchen mounts/returns reliably.
- [ ] Fix the two pre-existing eslint errors.
- [ ] Gate: tsc, eslint, vitest, next build, Playwright.
