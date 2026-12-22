# Voucher and Booklet System

Requirements supplied by the user on 2026-12-22, adapted to this codebase (Next.js, Supabase, Stripe Checkout). Phase 1 is built; later phases are listed at the end.

## Requirements

- **Codes**: 11 random digits plus a Luhn check digit. Stored as `CHAR(12)`, shown as `XXXX-XXXX-XXXX`.
- **Offers**: fixed or percent off the cart (with cap), fixed or percent off specific deals, free item, free delivery. Each has minimum spend, channel, day/time window, usage limit and expiry.
- **Signup offer**: a new account automatically gets one code from the active `is_signup_offer` campaign, by email and in its wallet.
- **Issuing**: one customer, a segment (All, Lapsed 30 days, VIP 5+ orders, signed up without ordering), or an anonymous print batch. CSV export and whole-batch revoke.
- **Booklets**: 2 to 4 campaigns in one pack, optionally unlocking week by week. A5 portrait, A4 2-up, and HTML email.
- **Wallet** `/account/vouchers`: Available (upcoming ones locked, at the bottom), Used, Expired, and "Claim paper voucher". Ticket cards with a colour rail (red = £ off, emerald = free item, amber = expiring within 48 hours, slate = used/expired), Copy, and "Apply & Order".
- **Checkout**: masked code input, "My Vouchers" picker, `/?voucher=CODE` capture, and refusals that say what to do next ("Add £3.50 more to unlock £5 off").
- **Admin** `/admin/vouchers`: Analytics, Campaigns (live ticket preview), Booklets, Issue & Batches, Code Inspector (find by code, email or phone; extend, add a use, pause, revoke).
- **Print** `/admin/vouchers/print/[batchId]?layout=a5|a4-2up`: no page chrome, inline SVG QR codes with a 3mm quiet zone.

## Rules

1. Voucher money is integer pence. `orders` stays in numeric pounds; convert once, at the boundary.
2. Discounts are computed on the server from database prices only.
3. Order of calculation: food subtotal after deal savings, minimum spend (delivery excluded), discount, cap, then delivery.
4. Two-phase redemption: reserve at checkout, commit on payment, release on failure or expiry, optional reinstate when the shop cancels.
5. Failed code attempts: 5 per 10 minutes per user or IP, then 429. The check digit is verified before any database read.
6. First-order offers check account history, phone, and household (2 per 90 days). `vouchers.skip_first_order_check` is the admin override.
7. Bulk email is unique on `(batch_id, user_id)`.

## Where this differs from the supplied spec

| Supplied | Built | Why |
|---|---|---|
| Hold lasts 10 minutes | Caller passes the hold time; checkout will use 35 minutes with a 30-minute Stripe session | Stripe Checkout sessions cannot expire in under 30 minutes. A shorter hold would free the code while the discounted session could still be paid. |
| Sweep every 5 minutes | `reserve_voucher` frees lapsed holds on its own code first; `release_expired_voucher_reservations()` sweeps everything on demand | `pg_cron` is not installed, and capacity is correct without a scheduler. |
| `collection` | `pickup` | Matches `orders.order_type`. |
| Unique index on `is_signup_offer` | Same, limited to `is_active` campaigns | Past signup offers keep their flag for reporting. |
| `applicable_item_ids` / `applicable_deal_ids` | `applicable_deal_ids` | The two drafts disagreed. Only deals are targeted; the free item has its own column. |
| Address "hash" | Normalised postcode plus house number | A hash of so small an input is reversible, so it would add no privacy. The table is closed to the API roles. |
| - | A payment reported after its hold lapsed is still recorded as redeemed, raising `max_uses` if needed | The customer has already paid the discounted price. |

## Built in Phase 1

- `supabase/migrations/20261227000000_vouchers.sql`: 7 tables, RLS, and `reserve_voucher`, `commit_voucher`, `release_voucher`, `reinstate_voucher`, `claim_voucher`, `release_expired_voucher_reservations`.
- `lib/vouchers/code.ts` (codes), `evaluate.ts` (discount or refusal reason), `identity.ts` (phone and household keys).
- `supabase/tests/vouchers.sql`: database checks; the run command is in the file.

## Remaining phases

2. **Checkout wiring**: `/api/vouchers/validate` with rate limiting; reserve after the order insert in `/api/checkout` (release before deleting an order on failure); `expires_at` on the Stripe session; commit inside `markPaid`; release on `checkout.session.expired`; reinstate on kitchen reject and admin cancel. `/api/checkout` `items[]` does not change; the code is a new optional field.
3. **Customer**: signup issue and email, wallet, claim, `?voucher=` capture, checkout picker.
4. **Admin**: campaigns, issuing, batches, inspector, bulk email.
5. **Booklets**, print layouts and analytics.

## Decisions (approved 2026-12-22)

- **Stacking**: vouchers always combine with meal deals. They do not combine with promo codes or loyalty rewards unless the campaign is `stackable`.
- **Day/time window**: tested against the fulfilment time (`scheduled_for`, or now for ASAP orders) in Europe/London, so a 10:00 pre-order for 14:00 qualifies for a 12:00-17:00 offer and a 16:45 order for 19:00 does not.
- **Function access**: all six voucher functions, `claim_voucher` included, run only as `service_role`. The claim route passes the user id from the verified session, never from the request body.
