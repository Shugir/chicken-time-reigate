# Ops Keep-Alive — plan and Phase 1 audit

Rollback point (Step 0): `3073c2ad7247a72ffe982cd8a1f5344625df99c9`

Scope: `/kitchen`, `/admin/dispatch`, `/driver/dashboard` + `lib/ops/` + `components/ops/` + tests.
Nothing under the customer storefront is touched.

## Phase 1 audit — how each screen syncs today

| screen | file | realtime | poll | manual |
|---|---|---|---|---|
| Kitchen | `app/kitchen/page.tsx:683` | `postgres_changes` on `orders` UPDATE, channel `kitchen-orders`, no lifecycle callbacks | none | none (no refresh button) |
| Dispatch | `app/admin/dispatch/page.tsx:539` | `postgres_changes` on `orders` `*`, channel `dispatch-board`, no lifecycle callbacks | none | `↻` / Refresh → `fetchBoard` |
| Driver | `app/driver/dashboard/page.tsx:74` | `postgres_changes` on `orders` filtered `driver_id`, channel `driver-orders-<id>`, no lifecycle callbacks | none | Refresh in header + empty state |

### What happens today on a bad connection

- **WebSocket disconnect / channel error:** `.subscribe()` is called with no status callback, so a
  `CHANNEL_ERROR` / `TIMED_OUT` / `CLOSED` is invisible. The screen keeps showing its last data and
  never resubscribes. Only a full page reload recovers.
- **Tab sleep / app switch:** no `visibilitychange` handling (Kitchen touches it only to nudge audio).
  Coming back from Maps shows whatever was on screen when the phone locked.
- **Network drop (`offline` → `online`):** no `online`/`offline` listeners anywhere. The board looks
  live while nothing is arriving.
- **401 during a long shift:** `/driver` redirects to `/sign-in` on 401 (`page.tsx:54`); Kitchen and
  Dispatch never check for 401 at all — a revoked session just yields `Failed to load dispatch board`.
- **Wake lock:** none. A kitchen tablet or driver phone sleeps on the wall/app-switch timer.

## Design

`lib/ops/keep-alive.ts` — pure, timer-free helpers (all unit-tested):

- `nextBackoff(attempt)` — 2s → 4s → 8s → 15s, capped 30s.
- `resolveConnectionStatus({ online, channel, lastSyncedAt, now })` — `offline` / `reconnecting` / `live`.
- `shouldEarlyRefresh({ online, hiddenForMs })` — proactive `refreshSession()` after > 5 min hidden.
- `needsSessionRefresh(status)` — `401` only.

`lib/ops/use-ops-keep-alive.ts` — one client hook used by all three screens:

- Wake Lock: acquire on mount, release on unmount, re-acquire on `visible`; graceful when unsupported.
- Realtime: subscribes through the caller's `createChannel` factory, watches status, tears down and
  resubscribes with bounded backoff, resets on `SUBSCRIBED`.
- Safety-net poll every 12s while online+visible, never overlapping, skipped while a channel
  callback is already fetching.
- Immediate (debounced) resync on `visible`, `online`, and `reconnecting` → `SUBSCRIBED`.
- `guard<T>(fn)` wrapper: on 401 → one `refreshSession()` → retry; if that fails, `sessionExpired`.

`components/ops/LiveStatusBadge.tsx` — pill + a top alert bar shown only when offline or expired.

Callers keep their own data fetching (`fetchOrders` / `fetchBoard`), so alarms, pack views and all
existing behaviour are unchanged; the hook only decides *when* to call them.

## Verification gate

`tsc --noEmit`, `eslint` on touched files, `vitest run`, `next build`, Playwright
(`ops-keep-alive` + `admin-kitchen-responsive` + `kitchen-routes` + `kitchen-acceptance`) against
`next start -p 3210 --workers=1`.

## Outcome (verified against `next start -p 3210`)

| gate | result |
|---|---|
| `tsc --noEmit` | 0 |
| `eslint` (all touched files) | 0 |
| `vitest run` | 1,309 passed (1,252 baseline + 57 new) |
| `next build` | 0 |
| `ops-keep-alive` E2E | 12 passed, 0 skipped |
| `admin-kitchen-responsive` | 21 passed |
| `kitchen-routes` + `kitchen-acceptance` + `ops-keep-alive` | 54 passed |
| all four together | 75 passed, 0 failed |

### Defects found while verifying (both fixed)

1. **A failed load still reported Live.** `/admin/dispatch` set its error banner but returned
   normally, so the hook recorded a successful sync: the board showed "Failed to load dispatch
   board" under a green Live pill. `fetchBoard` now throws, and `resolveConnectionStatus` puts
   `lastSyncFailed` ahead of channel health, with a regression test across every channel state.
2. **The badge overflowed the 375px dispatch header by 23px**, caught by the existing
   `admin-kitchen-responsive` suite. The badge moved to its own slim row on `/admin/dispatch` and
   `/driver`, leaving both headers exactly as they were.

### Fixtures

The driver E2E needed a driver profile. Rather than changing a real driver's password, a
`Driver E2E` row was linked to the existing `kitchen-e2e@chickentime.local` account and the
`Driver` permission added; both were reverted afterwards and no test orders were left behind.

