# Voucher and Booklet System

Requirements supplied by the user on 2026-12-22, adapted to this codebase (Next.js, Supabase, Stripe Checkout). All five phases are built.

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
| Hold lasts 10 minutes | Caller passes the hold time; checkout uses 35 minutes with a 31-minute Stripe session | Stripe refuses an expiry under 30 minutes by its own clock, so exactly 30 can fail. A shorter hold would free the code while the discounted session could still be paid. |
| Sweep every 5 minutes | `reserve_voucher` frees lapsed holds on its own code first; `release_expired_voucher_reservations()` sweeps everything on demand | `pg_cron` is not installed, and capacity is correct without a scheduler. |
| `collection` | `pickup` | Matches `orders.order_type`. |
| Unique index on `is_signup_offer` | Same, limited to `is_active` campaigns | Past signup offers keep their flag for reporting. |
| `applicable_item_ids` / `applicable_deal_ids` | `applicable_deal_ids` | The two drafts disagreed. Only deals were targeted at first; `applicable_item_ids` was added on 2026-12-23, see below. |
| Address "hash" | Normalised postcode plus house number | A hash of so small an input is reversible, so it would add no privacy. The table is closed to the API roles. |
| - | A payment reported after its hold lapsed is still recorded as redeemed, raising `max_uses` if needed | The customer has already paid the discounted price. |

## Built in Phase 1

- `supabase/migrations/20261227000000_vouchers.sql`: 7 tables, RLS, and `reserve_voucher`, `commit_voucher`, `release_voucher`, `reinstate_voucher`, `claim_voucher`, `release_expired_voucher_reservations`.
- `lib/vouchers/code.ts` (codes), `evaluate.ts` (discount or refusal reason), `identity.ts` (phone and household keys).
- `supabase/tests/vouchers.sql`: database checks; the run command is in the file.

## Built in Phase 2

- `supabase/migrations/20261228000000_voucher_checkout.sql`: failed-attempt limiter, and `reinstate_voucher` also closes a hold whose payment report has not arrived.
- `POST /api/vouchers/validate`: discount preview, or a refusal reason with the detail needed to act on it. Checkout shares its limiter. Only unknown codes and codes belonging to another account count as failed attempts.
- `POST /api/checkout`: optional `voucher_code` and `voucher_source`; `items[]` is unchanged. A voucher order needs a valid UK phone number. A customer who backs out of Stripe and retries has the old session closed, then the voucher is held again.
- Stripe webhook: `checkout.session.completed` commits, `checkout.session.expired` releases, and a database failure returns 500 so Stripe retries.
- Kitchen reject and dispatch cancel accept `reinstate_voucher` (default true).
- `lib/checkout/price-basket.ts`: basket pricing, moved out of the checkout route unchanged and shared with validate.

## Built in Phase 3
- **Welcome voucher:** the storefront calls `POST /api/vouchers/welcome` once a new customer is signed in, so sign-up itself cannot fail because of vouchers and password, confirmed-email and OAuth sign-ups all take the same path. Opening the wallet also issues it if that call was missed. One per customer, valid 30 days (campaigns have no validity column), only for accounts under 7 days old and newer than the campaign. A failed email stays queued in `voucher_email_logs` and is retried on the next call.
- **Customer APIs:** `GET /api/vouchers/my`, `POST /api/vouchers/claim` (same Luhn check and limiter as checkout), and `POST /api/vouchers/eligible`, which prices the signed-in customer's vouchers against the basket for the checkout picker.
- **Wallet:** `/account/vouchers`, linked from the account navigation.
- **Capture:** `?voucher=CODE` on any storefront page is kept in sessionStorage with its source, removed from the address bar, and confirmed with a toast.
- **Checkout:** code entry, "My Vouchers" picker, refusal reasons with a next step, and a voucher line in the summary.
- **Staff:** "Give the voucher back" is ticked by default in dispatch cancel and in a new kitchen reject dialog. The kitchen had no reject dialog, so it appears only for voucher orders; other rejects stay one tap.
- No migration in this phase.

## Built in Phase 4
- `supabase/migrations/20261229000000_voucher_admin.sql`: customer segments and search, atomic batch issuing, email claiming, the welcome-offer swap, support overrides, batch counts and export. Service-role only. Adds a `sending` status and two attempt times to `voucher_email_logs`.
- **Access:** `/admin/vouchers` and `/api/admin/vouchers/**` need a new `Vouchers` staff permission. Owners have it automatically; others are given it under staff permissions. It is separate from `Promotions` because it opens customer search and bulk email.
- **Campaigns:** create, edit, switch off, and delete while no code has been issued. Editing a campaign changes codes already issued, and the editor says so. One welcome offer at a time, swapped in one transaction.
- **Issuing:** one customer, a segment or a print batch of up to 5,000. The browser picks the batch id, so a repeated request makes one batch. Segments count orders by the same rule as "first order only", and leave out staff and unconfirmed accounts.
- **Email:** 20 per request with a 600ms gap; the page calls again until none are left. Each recipient is locked before sending, and Resend gets the log row's id as its idempotency key. An email with no clear answer is retried only within 23 hours, while Resend still recognises the key; after that it stays unconfirmed, because a missed email is better than a second one. Without a mail key nothing is marked as sent.
- **Inspector:** lookup by code, name, email or UK phone. +7 days on an expired code counts from today. Revoking is final.
- Marketing consent was not covered here; Phase 4.5 adds it.

## Built in Phase 4.5: marketing consent and unsubscribe
- `supabase/migrations/20261230000000_marketing_consent.sql`: `customer_marketing_preferences` (off by default, with when and how it last changed), `set_marketing_opt_in`, `marketing_email_allowed`, `voucher_segment_counts`, and a `skipped` email status.
- **Own table, not `profiles`.** Customers can update every column of their own profile row, so consent evidence kept there could be edited. Here they can read their own row; every change goes through the server.
- **Opting in:** an unticked box on sign-up, and a switch under Account.
- **Unsubscribe link:** signed with HMAC-SHA256 and valid for a year after the voucher ends. Opening it changes nothing, because mail scanners open links; the button, or a one-click POST from the mail provider (RFC 8058), does. No sign-in needed.
- **Signing key:** `UNSUBSCRIBE_SECRET` if set, otherwise the Supabase service-role key. Links signed with either still work after the secret is added. Changing the key in use breaks links already sent.
- **Email rule:** staff-issued voucher emails go only to people who opted in, for one customer as well as for a group. It is checked when the batch is made and again just before each send. Everyone in the group still gets the voucher in their wallet. A group email with nobody opted in is refused.
- **Welcome voucher email:** sent on sign-up whether or not the box was ticked, with the unsubscribe link. Get this checked against PECR before go-live.

## Built in Phase 5: booklets, print and analytics
- `supabase/migrations/20270102000000_voucher_booklets.sql`: slot labels, `save_voucher_booklet`, `voucher_batch_print`, `voucher_analytics`, and booklet support in the batch functions. Service-role only.
- **Booklets:** two to four campaigns, each with a label, a start day and a length. An issued voucher keeps the label, offer and dates it was issued with. The cover (title, colour, terms) is read live, so editing it shows if an old batch is printed again. An issued booklet can be switched off but not deleted.
- **Issuing:** one code per voucher, joined by `booklet_group_id`. A booklet with a switched-off campaign cannot be issued. A print batch is limited to 5,000 codes, so 1,250 booklets of four.
- **Email:** one email per customer with every voucher in it, under the same consent, idempotency and unsubscribe rules as Phase 4.5.
- **Print page:** `/admin/vouchers/print/{batch}`, for booklets and for single-campaign print batches (four strips to a sheet). Codes that are used, claimed, expired or revoked are left out, and the page says how many.
- **Print CSS:** `components/admin/vouchers/voucher-print.css`. `globals.css` sets the page to the 80mm till roll and clears every background when printing; the voucher rules undo that only where a `.voucher-print` element is on the page. Sizes are multiples of `--mm`, so the builder preview is an exact miniature.
- **Analytics:** committed vouchers on paid orders only, by the day the order was placed, after discounts and refunds. ROI is revenue divided by discount given. "Rate" is the share of codes issued in the period that have been used, while "Redeemed" counts redemptions in the period, so the two need not divide into each other. Vouchers added to a wallet without an email count under the email channels, because a batch does not record a separate channel for them.

## Decisions (approved 2026-12-22)

- **Stacking**: vouchers always combine with meal deals. They do not combine with promo codes or loyalty rewards unless the campaign has `combines_with_codes` (called `stackable` until 2026-12-23).
- **Flash deals** (`AUTO_APPLY` promotions, decided 2026-12-22): combine with promo codes and with vouchers, whatever the campaign's settings. A loyalty reward stays the only discount on an order, so it replaces the flash deal. The promo code comes off first, then the flash deal, then the voucher, and together they never exceed the food total. Checkout, the voucher preview and `/api/auto-apply` share one server-side lookup in `lib/checkout/flash-deal.ts`.
- **Promo codes and flash deals on meal deals** (decided 2026-12-22): percentages and minimum orders use the deal price the cart shows, not the menu prices inside the box. A deal that loose items complete counts too: checkout shows it as its own line, and codes, flash deals and vouchers are worked out on what is left.
- **Day/time window**: tested against the fulfilment time (`scheduled_for`, or now for ASAP orders) in Europe/London, so a 10:00 pre-order for 14:00 qualifies for a 12:00-17:00 offer and a 16:45 order for 19:00 does not.
- **Function access**: all six voucher functions, `claim_voucher` included, run only as `service_role`. The claim route passes the user id from the verified session, never from the request body.
- **Stripe expiry, retry and phone check**: the 31-minute session, reuse of an abandoned hold, and the required UK phone number are approved as built.

## Deleting (2026-12-23)

- **Who:** staff whose role is `owner` or `admin`, the check staff management already uses (`isOwnerOrAdmin`). They still need to be able to open Vouchers. A manager with the `Vouchers` permission sees no Delete button and gets a 403 from every delete route and from the preview.
- **How:** one database function, `delete_voucher_record`, for vouchers, batches, booklets and campaigns. The confirmation calls the same function in preview mode, so its counts follow the same rules.
- **Unused** codes are removed, with their empty batches and email logs. **Used** codes are archived (`deleted_at`, always revoked), along with the batch, booklet or campaign being deleted. A code given back after a cancelled order counts as used, because that order still points at it.
- **Refused (409):** while a checkout holds one of the vouchers, and for the live signup offer, both the campaign and its batch.
- **Deleting a campaign** also takes it out of its booklets. A booklet left with fewer than two vouchers is switched off until another is added.
- **Archived rows** are left out of every admin list, count, export and print sheet, and cannot be edited, issued or used. Analytics still counts what they cost and earned. Removed unused codes no longer count as issued.

## Several vouchers and targeting (2026-12-23)

- **Migration:** `supabase/migrations/20270107000000_voucher_stacking_targeting.sql`.
- **How many:** up to 3 on one order (`MAX_VOUCHERS_PER_ORDER`, and the same number in `reserve_voucher`). A campaign with `stackable` off must be the only voucher. The voucher chosen first stays; the other is refused with the reason.
- **Order of discounts:** free item, amount off a deal, percentage off a deal, targeted amount, targeted percentage, amount off the order, percentage off the order, delivery. The order they were entered in makes no difference to the price. Each works on what the ones before it left, so the food never goes below zero and no box, item or delivery fee is discounted twice.
- **Holds:** `reserve_vouchers` holds all of them or none. Commit, release and reinstate act on every voucher of the order.
- **Targeting:** any offer type can name deals (`applicable_deal_ids`) and menu items (`applicable_item_ids`). A free item can be a list, and the cheapest one in the basket is free. Menu items count when bought on their own, not inside a deal. A category in the builder only filters the list: what is saved is the items, so items added later are not included.
- **Checked on the server** in the preview, at checkout and before the hold.
- **Analytics** splits an order's revenue between its vouchers, so it is counted once.

## Pre-Go-Live Checklist & Separate Hardening Items

### Checklist, in this order

1. Apply the production migrations: `20261227000000_vouchers.sql`, then `20261228000000_voucher_checkout.sql`, then `20261229000000_voucher_admin.sql`, then `20261230000000_marketing_consent.sql`, then `20261231000000_profiles_column_grants.sql`, then `20270101000000_customer_order_reward_writes.sql`, then `20270102000000_voucher_booklets.sql`, then `20270103000000_voucher_deletes.sql`, `20270104000000_voucher_targeted_email.sql`, `20270105000000_store_order_mode.sql`, `20270106000000_loyalty_rates.sql` and `20270107000000_voucher_stacking_targeting.sql`. Deploy the code soon after the last one: the old code reads `stackable` with its old meaning.
2. Subscribe the production Stripe webhook endpoint to `checkout.session.expired`, alongside `checkout.session.completed`. Without it, an abandoned voucher stays held until its 35 minutes lapse.
3. Deploy the code.
4. Pay for one voucher order and abandon another in Stripe test mode, with webhooks delivered to the app. Real webhook delivery has not been tested yet.

### Hardening items (older than vouchers, each fixed in its own branch before go-live)

- **Order stuck at `pending` when the customer closes the tab.** Fixed on 2026-12-23: the webhook reads the hold back from Stripe and passes `authorised`, and answers 500 so Stripe retries when Stripe or the database could not be reached. Covered by `app/api/webhook/tab-close.test.ts`. As it was: reproduced locally on 2026-12-23 with a signed `checkout.session.completed` event carrying `payment_status: 'unpaid'`: the order stayed `pending` and its voucher was spent. With manual capture, Stripe completes the session as `payment_status: 'unpaid'`. The webhook calls `markPaid` without `authorised`, so it skips the order; only the customer's return to the site (`/api/checkout/confirm`) moves it on. The kitchen does not list `pending` orders, so the card is held for an order nobody sees. A voucher on it is still committed. Fix: have the webhook read the PaymentIntent and pass `authorised`, as the confirm route does.
- **Deal price trusted from the browser.** Fixed on 2026-12-22 in `05ed3f53`: deal boxes are priced only from the database and a deal that is not live is refused. As it was: confirmed by running `pinnedCartDiscount`. For a live deal the discount is capped at what the deal really saves. When `deal_id` matches no live deal (unknown, paused or expired), there is no cap, and the submitted price sets the discount, limited only by the food subtotal. Fix: in `lib/checkout/price-basket.ts`, refuse a basket that names a deal that is not live, and refuse negative deal prices. Voucher discounts already ignore deals that are not live.
