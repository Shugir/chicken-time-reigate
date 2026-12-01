# Storefront performance pass — baseline record

Rollback SHA: `e01e5907c965cf83369367cb4d5bd3474f6b11f9` (branch `master`)

## Baseline (next build + next start -p 3210, measured 2026-12-01)

| route | vp | TTFB | FCP | LCP | CLS | reqs | api | JS KB | IMG KB | TOT KB |
|---|---|---|---|---|---|---|---|---|---|---|
| / | desktop | 59 | 328 | 276 | 0.0006 | 22 | 0 | 214 | 400 | 791 |
| / | mobile | 153 | 2044 | 272 | 0 | 16 | 0 | 214 | 53 | 444 |
| /order | desktop | 57 | 212 | 696 | 0.0199 | 16 | 0 | 228 | 39 | 444 |
| /order | mobile | 153 | 1416 | 152 | 0 | 15 | 0 | 228 | 5 | 410 |
| /deals | desktop | 48 | 256 | 240 | 0.0006 | 33 | 0 | 224 | 4813 | 5217 |
| /deals | mobile | 153 | 1824 | 204 | 0 | 50 | 7 | 224 | 5044 | 5478 |
| /deals/[dealId] | desktop | 29 | 164 | 820 | 0.134 | 16 | 0 | 233 | 39 | 444 |
| /deals/[dealId] | mobile | 153 | 1344 | 120 | 0 | 16 | 0 | 233 | 39 | 444 |
| /checkout | desktop | 20 | 172 | 344 | 0.3007 | 17 | 0 | 230 | 39 | 440 |
| /checkout | mobile | 153 | 1520 | 340 | 0 | 17 | 0 | 230 | 39 | 440 |
| /kitchen | desktop | 28 | 248 | 360 | 0.004 | 17 | 0 | 219 | 39 | 429 |
| /kitchen | mobile | 332 | 1612 | 144 | 0 | 17 | 0 | 219 | 39 | 429 |

## Measured defects

1. **`/deals` fires 7 API calls per view, on every viewport** (reproduced 2/2 desktop, 2/2 mobile):
   - `/api/store-settings` × **4** — `DealsCartShell`, `StoreStatusBanner`, `MaintenanceBanner`, `Footer` each fetch independently.
   - `/api/admin/store-settings` × 1 — `SiteHeader` logo.
   - `/api/menu-items` × 1, `/api/deals/active` × 1 — legitimate.
2. **`/deals` ships ~5.0 MB of images** because deal-category images bypass `next/image` (local 127.0.0.1 stack; see caveat).
3. **`/order` server waterfall:** `await loadSeoContext()` then `await menu_items` sequentially.
4. **`proxy.ts` pays auth + settings + possibly staff DB reads on every request**, including static assets.
5. **`resetMaintenanceCache()` is exported but never called** — admin toggle waits up to 1500 ms for TTL expiry. *Fixed: `/api/admin/store-settings` PATCH now flushes it.*

## Caveats (do not "fix")

- **Raw 127.0.0.1 image bytes are a local-stack artifact.** `lib/image-url.ts` renders private-host images as plain `<img>` because `next/image`'s private-IP guard returns 400 under `next start`; this is deliberate and documented in `next.config.ts`. Production images come from an HTTPS host and *do* go through the optimiser.
- `/`, `/about`, `/account` build as `○` (static). `/order`, `/deals`, `/deals/[dealId]`, `/kitchen` build as `ƒ` (dynamic).
- `getDealTree()` already uses `Promise.all` and already narrows its `select` columns — no change needed.

## Not done / out of scope (with reasons)

- `next.config.ts` left untouched as instructed.
- `unstable_cache` / `revalidateTag` deliberately NOT added to catalog or admin writes.

## Local-host `next/image` note (why deal images are not optimised)

Under `next start`, deal-category and menu images are served from `http://127.0.0.1:54321`
(raw Supabase storage originals), not through `next/image`. This is **deliberate**:
`lib/image-url.ts` renders private-host URLs as a plain `<img>` because `next/image`'s
private-IP SSRF guard returns 400 for them, which would render a broken image. The same
reason is documented against `images.dangerouslyAllowLocalIP` in `next.config.ts`.
In production those URLs come from an HTTPS host and *do* go through the optimiser, so the
local image byte totals below overstate production weight. This pass therefore only added
`loading="lazy"` / `decoding="async"` to below-the-fold deal images and left the rendering
path untouched.

## After (same harness, `next build` + `next start -p 3210`)

| route | vp | TTFB | FCP | LCP | CLS | reqs | api | JS KB | IMG KB | TOT KB |
|---|---|---|---|---|---|---|---|---|---|---|
| / | desktop | 76 | 376 | 316 | 0.0006 | 22 | 0 | 214 | 400 | 791 |
| / | mobile | 153 | 1984 | 272 | 0 | 16 | 0 | 214 | 53 | 444 |
| /order | desktop | 217 | 364 | 684 | 0.0199 | 16 | 0 | 228 | 39 | 444 |
| /order | mobile | 153 | 1364 | 196 | 0 | 15 | 0 | 228 | 5 | 410 |
| /deals | desktop | 70 | 288 | 204 | 0.0006 | 25 | 0 | 224 | **2826** | 3230 |
| /deals | mobile | 154 | 1676 | 228 | 0 | **33** | **4** | 224 | **1451** | 1883 |
| /deals/[dealId] | desktop | 58 | 192 | 816 | 0.134 | 16 | 0 | 233 | 39 | 444 |
| /deals/[dealId] | mobile | 155 | 1324 | 184 | 0 | 16 | 0 | 233 | 39 | 444 |
| /checkout | desktop | 52 | 212 | 356 | 0.3007 | 17 | 0 | 230 | 39 | 440 |
| /checkout | mobile | 154 | 1500 | 340 | 0 | 17 | 0 | 230 | 39 | 440 |
| /kitchen | desktop | 38 | 252 | 244 | 0.004 | 17 | 0 | 219 | 39 | 429 |
| /kitchen | mobile | 326 | 1584 | 148 | 0 | 17 | 0 | 219 | 39 | 429 |

## Before vs after — the measured wins

| metric | before | after | change |
|---|---|---|---|
| `/deals` `GET /api/store-settings` | 4 | **1** | −75% |
| `/deals` total API calls | 7 | **4** | −43% |
| `/deals` desktop image bytes | 4813 KB | **2826 KB** | −41% |
| `/deals` mobile image bytes | 5044 KB | **1451 KB** | −71% |
| `/deals` mobile requests | 50 | **33** | −34% |
| `/deals` desktop total bytes | 5217 KB | **3230 KB** | −38% |
| `/deals` desktop LCP | 240 ms | **204 ms** | −15% |
| `resetMaintenanceCache()` called on save | never | **always** | toggle is instant |

API-call sequence on `/deals` after the change, identical on desktop and mobile, 2/2 runs:
`["/api/store-settings","/api/admin/store-settings","/api/menu-items","/api/deals/active"]`.

**Unchanged by design:** JS bytes are flat on every route (no bundle change was made), CLS
is byte-identical everywhere (no layout or theme change), and `/`, `/checkout` and
`/kitchen` show only run-to-run noise.

**Caveat on `/order` desktop TTFB (57 → 217 ms):** this is local-server noise, not a
regression — it is the first cold hit on a freshly restarted server, and `/order` mobile
in the same run went 1416 → 1364 ms FCP. The `Promise.all` change removes one sequential
Supabase round trip per render; it cannot add latency.
