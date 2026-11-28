STATUS: IN PROGRESS

## Goal
Finish Kitchen Auto-Accept (ON/OFF) with Stripe manual capture + `/account` grouped order display, commit local checkpoints, and continue the dark hospitality UI upgrade across remaining storefront pages.

## Next steps
- [review] Review `git status` and create clean local commits on `master` (do not push) before starting the next page redesign.
- [ui] Upgrade remaining storefront pages (`/`, `/order`, `/contact`, `/about`) to match the dark hospitality design system (`#0f0d0d` / `#171515`, crimson `#E4002B`, gold `#FFC72C` for loyalty only).
- [test] `e2e/admin-marketing.spec.ts` was not re-run after the `next start` switch: its 27 earlier failures were 60s `networkidle` timeouts and it still contains periodic polling waits. Re-run it against `npx next start`.
- [test] Use the right principal per spec: `e2e/admin-marketing.spec.ts` needs an **owner** account (`E2E_ADMIN_EMAIL` / `E2E_ADMIN_PASSWORD`), while `e2e/kitchen-acceptance.spec.ts` needs a **Kitchen**-permission staff account and `e2e/account.spec.ts` / `e2e/checkout.spec.ts` need a customer. A staff-only account is correctly Denied here. Local fixtures: `admin-e2e@chickentime.local` (owner), `kitchen-e2e@chickentime.local` (Kitchen), `customer-e2e@chickentime.local` (customer, 1,450 pts, 1 order).
- [docs] Pre-launch setup: set `NEXT_PUBLIC_SITE_URL`, enter real Reigate NAP + FAQs in `/admin/marketing`, and test local Stripe webhooks via `stripe listen --forward-to localhost:3000/api/webhook`.

## Done
- [code] **Kitchen Auto-Accept ON/OFF + Stripe manual capture.** `store_settings.auto_accept_orders` (default true) + `orders.stripe_payment_intent_id` / `rejection_reason` / `accepted_at` (migrations `20261128000000_kitchen_acceptance.sql`, `20261128000001_kitchen_acceptance_columns.sql`). Checkout sends `payment_intent_data.capture_method: 'manual'` only when auto-accept is OFF. Webhook sends `paid → preparing`, authorised → `pending_approval`, idempotent on re-delivery. Kitchen gains an Incoming column with Accept (capture) / Reject (release or refund), an Auto-Accept switch, and an alert sound on arrival. Routes: `POST /api/kitchen/orders/[id]/accept|reject`, `GET|PATCH /api/kitchen/settings`.
  - **Deviation from plan:** `order_status` is an enum and has **no `rejected`** value. A rejection reuses `cancelled` with the reason in `rejection_reason`; the only new enum value is `pending_approval`. Budget applied in two migrations because Postgres forbids using a new enum value in the same transaction that adds it.
- [code] **`/account` grouped order lines.** `lib/account/group-lines.ts` reuses the `/track` grouping rule, so a deal shows `6× Chicken Meal` instead of 21 `1×` rows. Per-line prices are hidden when the lines exceed the paid total, with a "Deal pricing applied" note; `applied_deals` is not double-counted. History now counts lines, not exploded rows. Hardened with `asArray()` so a malformed `jsonb` modifier column cannot blank the page.
- [code] **`/account` dev-overlay issues fixed.** Root cause was `/api/promo-codes` returning `AUTO_APPLY` / `REWARD` promotions (no `code` by design) as blank offers, colliding on an empty React key. Now filtered to `VOUCHER` rows with a code (`lib/promo-codes/vouchers.ts`). Console is clean across all six tabs; added `priority` to the header logo for the LCP warning.
- [test] **Playwright switched to `npx next start`.** `playwright.config.ts` honours `E2E_WEB_COMMAND` and disables `reuseExistingServer` when set — an earlier run silently tested a 2-day-old dev server. `networkidle` removed from every spec: the shell holds a Supabase realtime websocket open, so it never settles (this was the cause of the 60s timeouts, not the filesystem).
- [test] **`checkout.spec.ts` no longer depends on wall-clock hours.** The Pay button is disabled while the shop is closed, so the two confirmation tests failed after 23:00. They now pin `/api/store-settings` open. Verified red (fails without the intercept) and green (passes with it) while the shop was genuinely closed.
- [test] **`e2e/admin-marketing.spec.ts` verified against `npx next start`:** 9/9 passing at ~2-3s each. Its earlier 27 failures were the `networkidle` timeouts, not the panel; it needs an owner-level login.
- [code] Automated SEO / AEO / GEO (`app/robots.ts`, `app/sitemap.ts`, `app/opengraph-image.tsx`, per-route `generateMetadata`, `FastFoodRestaurant` / `OfferCatalog` / `Offer` / `Menu` / `/contact` `FAQPage` JSON-LD) + `/admin/marketing` 3-tab panel + `/privacy` & `/cookies` (migration `20261127000000_marketing_seo.sql`).
- [ui] `/account` premium dark redesign (`max-w-6xl`, Account Hero, 6 tabs with `?tab=` deep links, `ready → On Way` stepper fix, `checkoutPromoCode` pre-fill, scoped profile query fix).
- [ui] `/checkout` premium dark 2-column redesign (`pendingDeals` display grouping so deals don't explode into 29 rows, byte-identical `/api/checkout` `items[]` payload, honest totals, 3 pre-existing lint issues fixed).
- [ui] `/track` & `/track/[id]` premium dark 2-column redesign (grouped receipt lines, honest deal-pricing note, `trackingStep()` alignment preserving pickup labels).
- [test] Playwright expanded to `375 / 768 / 1440` projects. Final gate: `tsc` 0, `eslint` (touched files) 0, **845 Vitest**, `next build` 0, **62 Playwright** across kitchen-acceptance + account + checkout at all three viewports.

## Blockers
- All recent work is uncommitted on local `master` (local git + local Supabase `127.0.0.1:54321` only).
- Local Stripe webhooks do not fire without `stripe listen --forward-to localhost:3000/api/webhook`; `supabase/config.toml` has no stripe block.
- 222 pre-existing ESLint errors remain in untouched files (`npx eslint <touched files>` must exit 0).
- `NEXT_PUBLIC_SITE_URL` and Reigate NAP are still local placeholders.
- Local-only Playwright fixtures exist in the dev DB: `kitchen-e2e@chickentime.local` (staff, `Kitchen`) and `customer-e2e@chickentime.local` (1,450 pts, 1 order). Not part of any migration.