STATUS: IN PROGRESS

## Refund slips print by themselves (2027-01-01), live
- **New migration `20270117000000_refund_printed_at.sql`** adds `refunds.printed_at`. The owner confirmed it is applied to the live database; the code went live as `191f1a7c` on 1 Jan 2027. Refunds made before it count as already printed.
- One server step decides who prints: `POST /api/refunds/claim-print` sets `printed_at` only where it is empty, for completed refunds under 12 hours old, and hands the slip to that caller only. The Refunds page (its own refund) and the kitchen board (any waiting refund) both use it, so a refund prints once.
- Only a device with the Epson set up asks. Without one, the Refunds page still asks whether to print, and the slip waits for the shop tablet.
- The kitchen board asks on a live order update and on each 12-second refresh. Live updates cover only orders being prepared or ready; refunds on other orders print at the next refresh. A kitchen tab in the background with no printer connected does not ask.
- A claimed slip that fails to print shows the usual "did not print" alert with Try again. Reloading the page loses that alert; reprint from Receipts > Refunds.
- Checks: tsc 0, eslint 0 on touched files, vitest 3425/3425 (without `.claude`), next build 0 against the local stack, Playwright `epson-printer` 13/13 at each of 1440, 768 and 375 with a stand-in printer. Against the local database, ten claims at once gave one slip, five times out of five. The owner confirmed on 1 Jan 2027 that a live refund printed once on the real Epson.

## Deals row on the homepage (2026-12-31), live
- Live as `5b9df121` on newchickentime.com. The owner applied `20270116000000_homepage_deals.sql`, and at 21:56 UTC the live homepage and `GET /api/homepage` both showed 12 deals. The migration adds three columns to `homepage_settings` (`deals_mode`, `deal_ids`, `deal_category_ids`) and starts as "Automatic deals".
- Two sites, two databases: newchickentime.com uses Supabase project `qsuzcsyhynuuzzvrpfcf` (the linked one). `chicken-time-reigate.vercel.app` uses `nxvtfcfwvqfihqxmtgpc` and is not the shop's site. The Vercel project this repo's tools can see is the second one, so its build log (`Could not find the table 'public.homepage_settings'`) says nothing about the live database.
- Design Page > HomePage has a "Deals row" editor: deals in a chosen order, whole deal categories, automatic, or no deals. Same `DesignPage` permission and the same API route as the products row; the two editors share `components/admin/homepage/pickers.tsx`.
- Only bundles are offered: they are the only deals with a price and a page of their own (`/order/deal/[id]`). `lib/homepage/deals.ts` uses checkout's own date check (`isDealLive`) and price booster (`boostDeal`). It also leaves out deals in a hidden category or section, and deals whose required items are all sold out. If nothing is left the section is hidden.
- Caching: only what is stored is cached. Dates and booster days are worked out on each request, and the page asks the new public `GET /api/homepage` for both rows when it opens, so an old cached page corrects itself. Saving a deal, deal category or deal section refreshes the homepage at once. A change made straight in the database can take one extra visit to show.
- Flash deals and promo codes come off the whole basket at checkout, so they are not in the card prices.
- Checks: tsc 0, eslint 0 on touched files, vitest 3417/3417 (without `.claude`), next build 0 against the local stack. Playwright `homepage-design` 4/4 at each of 1440, 768 and 375; `admin-kitchen-responsive` 7/7 and `app-separation` 6/6 at 1440, run before a last change to the size of the deal pictures.
- `/order` menu structured data now comes from `loadMenuSources` (the Google product feed's rows), so items in a hidden category are no longer published. On the live site that drops 20 of 111 items (buckets 8, drinks 6, sides 6). Database rows, admin and `/api/menu-items` are unchanged. No migration. Pushed and checked live on 1 Jan 2027: 89 visible items published, none of the 20 hidden ones.
- Go-live clean-up run on the live database by the user on 1 Jan 2027 (`scripts/go-live/cleanup-execute.sql`): all test orders, refunds, loyalty history and both test customers removed; 2 owner logins, 111 products, 65 deals and 4 vouchers kept. Its counts are fixed to that day, so it will stop if run again. Next: switch Stripe to live keys.
- Merchant Center, 1 Jan 2027: 121 products and 35 promotions match the site. Google had rejected all 35 promotions (30 "Site not working", 5 "No available products") and 8 products, most likely because Maintenance Mode (503 on every page) was on when it checked. Reviews requested for all 35 promotions, a website check for 7 products, and a policy review for Chicken Poppers (flagged "Illegal drugs"). Results pending. "I disagree with the issue" on a promotion can be used only once; it has not been used.
- Live deal pictures checked against live prices on 31 Dec 2026. All 43 category pictures (the ones on /deals) match. Of 65 individual deal pictures, 5 are wrong and need replacing in the admin: VARIETY BUCKETS 8PCS (says 37.99, site 38.99), VARIETY BUCKETS 6PCS (8-piece poster, 38.99, site 29.99), 10 BBQ WINGS BUCKET (12.99, site 14.99), RICE WITH WINGS (8.49, site 9.49), FILLET BOX MEAL (9.79 with a drink, site 10.79 without). Whether the meals that have no drink choice are meant to is for the owner to confirm.

## Only staff can change menu photos and the logo (2026-12-31), pushed
- The owner applied `20270115000000_storage_staff_writes.sql` to the live database on 2026-12-31. No site code changed. The live policies were read back the same day: only the two public view rules and the two logo rules exist.
- Before: any signed-in user, customers included, could add or replace files in `menu-images` and `brand`, and delete menu photos. Shown on the local stack.
- `menu-images`: no login can write directly. Every menu, deal and category photo already goes through `/api/admin/menu/upload`, which checks Menu Manager or Deals and uses the service role.
- `brand`: the logo still uploads from the browser in Store Settings, so its policies now need an owner or the `StoreSettings` permission, and allow only the file `logos/logo`. Campaign pictures go through the server. Anyone can still view both buckets.
- Checks: tsc 0, eslint 0, vitest 3399/3399 (without `.claude`), next build 0 against the local stack, Playwright `storage-writes` (new) 4/4 at each of 1440, 768 and 375, `homepage-design` 3/3 at 1440.
- The local `brand` bucket had a `logos/logo` record whose file was already missing; the test clean-up removed that record. The live logo is not affected.
- If `next build` fails with "unclosed alternate group", look for a new empty file in the project root with `{` in its name after a dot. A shell hook makes them.

## Homepage picture and products from the admin (2026-12-31), pushed
- `20270114000000_homepage_settings.sql` is on the live database (it was no longer waiting on 2026-12-31). It adds the `homepage_settings` table and the public `site-images` storage bucket.
- New sidebar group "11 Design Page" > "HomePage" at `/admin/design/homepage`. Permission `DesignPage`: Owner, Admin and Manager always have it, and User Control can give it to other staff. The page, its APIs and `/preview/home` all check it on the server.
- Main picture: JPG, PNG or WebP, at least 1920 x 1016 pixels, with at least a quarter of it showing in every view (about twice as wide as tall at most). The size comes from the hero box, the full width by the screen height less the 64px header (`lib/homepage/hero.ts`). An upload is only a preview until Publish. The default picture is 1774 x 887, so it would fail its own check; it is built in and not checked.
- Products row: the cards were invented samples and are now real menu items (`lib/homepage/products.ts`): products in a chosen order, whole categories, or automatic. Sold-out, hidden and deleted products are left out. When nothing chosen can be ordered the automatic mix is used.
- The homepage is cached for a minute at most and refreshed at once when staff save the homepage, a menu item, a category or the price booster.
- Checks: tsc 0, eslint 0 on touched files, vitest 3399/3399 (without `.claude`), next build 0 with Supabase pointed at the local stack. Playwright on that build: new `homepage-design` 3/3 at each of 1440, 768 and 375, `admin-kitchen-responsive` 7/7 and `app-separation` 6/6 at 1440. `homepage-design` changes the one settings row, so run it one project at a time; it puts the row back.
- Open: pictures that are uploaded but never published stay in `site-images`. The hero still says "OPEN NOW" when the shop is closed.

## Draft Terms of Service (2026-12-31), waiting for a solicitor
- The draft is `docs/legal/terms-of-service-draft.docx`, kept out of git because it holds notes for the solicitor. `/terms` is unchanged and still says "coming soon".
- Open: the solicitor's review, a terms link at checkout, and menu items with no allergens recorded (33 of 94 in the local database, mostly drinks, but also Mac & Cheese, Strawberry Milkshake and Beer-Battered Onion Rings).

## Company details on the site (2026-12-31), pushed
- The footer and the privacy page show the company name, number, place of registration and registered office, from `lib/company.ts`. The wording was checked against the Companies House page on 2026-12-31. Change it there if the register changes.
- Checks: tsc 0, eslint 0, vitest 3358/3358 (without `.claude`), next build 0, Playwright `app-separation` 6/6 at 1440, 768 and 375, and nothing covers the text at those sizes.
- Open: `/terms` still says the full terms are coming soon. Emails do not show the company details.

## The shop opened in 2018 (2026-12-31), pushed
- The footer and the About description said 2019; the owner confirmed 2018. tsc 0, eslint 0, vitest 3358/3358 (without `.claude`), next build 0.

## The shop is called New Chicken Time (2026-12-31), pushed
- "Chicken Time" and "Chicken Time Reigate" are now "New Chicken Time" in pages, page titles, structured data, the Google feeds, emails, printed slips, reports, share captions and the customer app's name. CT Admin, CT Kitchen and CT Driver keep their names.
- The home page title is "New Chicken Time | Fried Chicken Delivery in Reigate", so the town stays in search results.
- Not changed: the logo images and food photos still say "Chicken Time" (needs new artwork from the owner), and anything saved in the live admin (Marketing, email sender name).
- Checks: tsc 0, eslint 0, vitest 3358/3358 (without `.claude`), next build 0. Playwright `epson-printer`, `pwa`, `app-separation` and `marketing-consent` pass at 1440, 768 and 375. `marketing-consent` needs the server started with `UNSUBSCRIBE_SECRET=local-e2e-only`.
- Three older tests fail and do not depend on the name: `/terms` has no head metadata, `/about` has no shop name in its title, and the "invalid social link" test never leaves the field, which is when the error shows.

## Only newchickentime.com in the repo (2026-12-31), pushed
- The shop is "New Chicken Time" at https://newchickentime.com. The matching .co.uk without "new" belongs to someone else: never use it, not even as test data.
- 62 mentions in 14 test files changed. No site code changed. tsc 0, eslint 0, vitest 3358/3358 (without `.claude`).

## Staff buttons on My Account (2026-12-31), pushed
- `/account` shows staff a "Staff areas" row with a button for each area they may open: Admin, Kitchen / Dispatch, Driver. The rules are in `lib/staff/areas.ts`, from the same permissions the areas check. Customers get nothing.
- Driver shows only when the Driver permission is ticked. Owners do not get it, because the board also needs a driver profile.
- Hidden in the installed customer app, which stays on the public site.
- Checks: tsc 0, eslint 0 on touched files, vitest 3358/3358 (without `.claude`), next build 0. Playwright `app-separation` 6/6 and `pwa` passed at 1440, 768 and 375. `account.spec` skipped itself (no test customer login set), so the page was not opened as a customer in a browser. No migration.

## Each installed app stays in its own area (2026-12-31), pushed
- **Cause:** `proxy.ts` sent a signed-out visitor to `/sign-in` without saying which page they had opened, and sign-in then sent all staff to the admin. So CT Kitchen opened the admin after signing in.
- The proxy now passes the page as `next`, and `afterSignIn` (`lib/auth/after-sign-in.ts`) returns staff to that app. Customers are never sent into a staff area. In the installed customer app, staff stay on the public site. In a browser tab, staff who sign in from the website still go to the admin or driver board.
- Signing in to a staff app shows that app's name, without the public header, footer, Home or Sign up. Sign out and "Session expired" return to the same app's sign-in; before, kitchen and admin sign-out went to the public home page.
- Installed CT Admin hides its links to the kitchen and dispatch (`installed:` variant in `globals.css`); a browser tab keeps them. The dashboard's order tiles now open `/admin/orders` everywhere.
- Access Denied offers "Sign in as someone else". In `/ops` it no longer links to the admin.
- `/admin/redirect` tries Kitchen last, so staff with any admin page land on that, and staff with none see Access Denied instead of the sign-in form again.
- **Limit:** the four apps share one address, so they share one sign-in per device. Signing in or out in one changes all of them. What a person can open is still decided by their permissions in User Control.
- Checks: tsc 0, eslint 0 on touched files, vitest 3356/3356 (without `.claude`), next build 0. Playwright `app-separation` (new), `pwa`, `epson-printer` and `kitchen-acceptance` 29/29 at each of 1440, 768 and 375. At 1440, `driver-dashboard`, `ops-keep-alive`, `admin-orders`, `account`, `signup-and-history` and `admin-kitchen-responsive`: 19 passed, 9 skipped. `maintenance-mode` skipped itself, so it did not run. The installed state was simulated; it has not been seen on the shop tablet. No migration.

## Every shop receipt prints on the Epson (2026-12-30), pushed
- The owner confirmed on 30 December that the shop tablet now prints on the TM-m30II.
- Moved from the browser's print window to the Epson, on devices that have it set up: the receipt in Orders and in Receipts (list button and drawer), refund receipts in Receipts and Refunds, and "Print 80mm" in the Reports Hub. `refundSlip` and `reportSlip` in `lib/escpos.ts` carry the same content as the browser slips. With no Epson set up, the browser window is used as before.
- "Set Up Printer" is on those four pages too. The set-up is shared with the kitchen and dispatch boards on the same device.
- A failed print shows one message at the bottom of any admin page (`AdminPrintFailures` in the admin layout). "Use tablet printing" is offered only while the screen that asked is open, because the browser prints what that screen holds.
- **Removed:** the Reports Hub "Network printer" button, `/api/admin/reports/print`, `/api/admin/print` and `lib/printer.ts`. They connected to `localhost:9100` on the web server, which can never reach the shop, and `/api/admin/print` would connect to any address it was given. If tsc then names those routes in `.next/dev/types/validator.ts`, that generated file is stale: delete it.
- **Left on the normal print window on purpose:** A4 reports, A5/A4 vouchers and booklets, and the receipt customers print from their own account.
- Checks: tsc 0, vitest 3339/3339 (without `.claude`), next build 0 with Supabase pointed at the local stack. eslint 0 on touched files except two errors in `app/admin/receipts/page.tsx` that were there before. Playwright `epson-printer` and `kitchen-acceptance` 18/18 at each of 1440, 768 and 375 with a stand-in printer; `admin-orders`, `kitchen-routes`, `admin-kitchen-responsive` and `ops-keep-alive` 20 passed, 2 skipped. Looked at at all three widths. No migration. Refund and report slips have not been printed on the real printer.

## Epson prints on the printer staff picked, even if Chrome does not list it (2026-12-30), pushed as `ae0068c2` and live
- With `14471caf` live, the shop tablet showed "Epson On", but Reprint said "The printer is not connected to this app". That message means Chrome's list of allowed printers (`getPorts()`) was empty, although the set-up is only saved after a printer is picked. Why it was empty is not known: Chromium's source says a Bluetooth printer should be remembered.
- The app now keeps the printer picked since it was opened and prints to that, and asks Chrome's list only when none has been picked. It no longer calls `forget()` on other printers, which was the only place the app itself could remove a permission.
- With several failed slips waiting, picking the printer for one is enough: "Connect printer" on the others prints without asking again.
- **Limit:** if Chrome still lists nothing after the app is closed and reopened, staff have to tap Connect printer once each time they open it.
- Checks: tsc 0, eslint 0 on touched files, vitest 3341/3341 (without `.claude`; the two new tests fail on the old code), next build 0 with Supabase pointed at the local stack, Playwright `epson-printer` and `kitchen-acceptance` 14/14 at each of 1440, 768 and 375 with a stand-in printer that is never listed. No migration. No slip has yet been confirmed on the real printer.

## Epson stays set up when its test slip fails (2026-12-30), pushed as `14471caf` and live
- On the shop tablet the app now lists `TM-m30II_101067` (after pairing it in Android and allowing Chrome "Nearby devices"), but Reprint still opened the print window. The header still said "Set Up Printer": the set-up was only saved after a successful test slip, so a failed test sent every print to the browser without a word. It is now saved once the printer is chosen, and a failed print shows its message.
- A printer that connects but does not answer the status check is now sent the slip anyway. If it does not confirm printing either, the message says to check for a printout.
- Why the test slip failed on the tablet is not known yet: the message was not reported.
- Checks: tsc 0, eslint 0 on touched files, vitest 3340/3340 (without `.claude`), next build 0 with Supabase pointed at the local stack, Playwright `epson-printer` 5/5 and `kitchen-acceptance` at 1440, 768 and 375 with a stand-in printer. No migration.

## Kitchen and dispatch print straight to the Epson TM-m30II (2026-12-30), pushed as `c7575be3` and deployed
- **Cause:** every kitchen print used `window.print()`, which only reaches printers the tablet's own print service knows. The shop's TM-m30II is on Bluetooth, so the tablet (TCL 8188G, Android, Chrome) showed its print window. Uber Eats talks to the printer directly. The printer icon on the dispatch board posted to `/api/admin/print`, which connects to `localhost:9100` on the server and can never reach the shop.
- **Fix:** Chrome 138+ on Android can open the printer's Bluetooth serial port (Web Serial). `lib/bluetooth-printer.ts` opens it for one slip, checks cover and paper, sends the slip, waits for the printer to confirm, then closes it so Uber Eats can print. It retries while the printer is busy. `lib/escpos.ts` builds the kitchen ticket, receipt and test slip at 48 or 35 characters (80mm or 58mm paper) and strips control characters from customer text.
- **Screens:** "Set Up Printer" on the kitchen and dispatch boards (`components/ops/EpsonPrinter.tsx`). The setting is kept on the device. Reprint, the receipt on Dispatch & Print, the receipt on driver assignment and the dispatch printer icon all use it. A failed print shows a message with "Try again" and "Use tablet printing". With no Epson set up, the browser print window is used as before, now for the dispatch printer icon too.
- `generateReceiptBuffer` moved from `lib/printer.ts` to `receiptSlip` in `lib/escpos.ts`. Slips now select the WPC1252 character table: the printer starts on PC437, where the pound sign byte prints as another character.
- **No migration.** Nothing prints when an order is accepted; that was so before and is unchanged.
- Checks: tsc 0, eslint 0 on touched files, vitest 3339/3339 (without `.claude`), next build 0 with Supabase pointed at the local stack. Playwright on that build: new `epson-printer` 4/4 and `kitchen-acceptance` at 1440, 768 and 375; `kitchen-routes`, `admin-kitchen-responsive` and `ops-keep-alive` pass, 2 skipped. Looked at at all three widths. These use a stand-in printer.
- **Not tested, needs the real tablet and printer:** connecting over Bluetooth from the installed app, whether the connection is remembered after a restart, sharing with Uber Eats, the pound sign, paper width and cutting.
- Set-up on the tablet, once deployed: update Chrome (138 or later); pair `TM-m30II_xxxxxx` in Android Bluetooth settings (passkey `0000` if asked); open the kitchen app; Set Up Printer; pick the paper width; Connect printer and print a test; choose the Epson.
- Left alone: `/api/admin/print` now has no caller and connects to any address in `printerIp`, so it should be removed. The Reports page's "Network printer" button has the same `localhost:9100` problem.

## Released (2026-12-27)
- Everything up to `6066e058` is on GitHub and deployed by Vercel. The owner reports migrations `20270108000000` to `20270113000000` applied to prod. This replaces the "not pushed" and "applied to local only" notes in the entries below.
- Stripe refund events tested on the live site in Stripe test mode, 27 December. A £3.00 part refund made in the Stripe dashboard (order #786855) was recorded once, by "Stripe dashboard", and took 14 of 32 points. A full refund on card 4000 0000 0000 5126 (order #A942D9) failed as intended: the Dashboard alert and the Failed refunds list both showed it, the points came back, and net sales left it out. No refunds were pending beforehand. "Mark as repaid" then cleared both. Not tested live: "Refund again".
- `newchickentime.com` is served by a different Vercel account from the `chicken-time-reigate` project under `shugirs-projects`, so that project's logs do not cover the live site.
- Still to do by the owner: switch Maintenance Mode off when ready. Before taking real payments: clear the test data, set the live `STRIPE_SECRET_KEY` and the live webhook's `STRIPE_WEBHOOK_SECRET` in Vercel, and give the live webhook the same five events.

## New homepage hero picture (2026-12-27), committed locally, not pushed
- `app/page.tsx` shows `public/hero-menu.webp` (1774x887, supplied by the owner) instead of the Unsplash photo. The clock logo in it sits behind the headline, so a shade behind the text keeps the text readable. `sizes` accounts for the picture filling the height, which stops it looking blurry on phones and tablets.
- Checks: tsc 0, eslint 0 on `app/page.tsx`, vitest 3321/3321 (without `.claude`), next build 0 with Supabase pointed at the local stack. Looked at on that build at 375, 768 and 1440: no overflow. No migration.

## Failed refunds raise an alert; refunds on deleted orders stop retrying (2026-12-27), committed locally, not pushed
- **New migration `supabase/migrations/20270113000000_refund_settled.sql`** (`refunds.settled_at`, `settled_by`), applied to local only. Apply it to prod after `20270112000000` and before deploying this code: without it the alert never shows and the Failed refunds list cannot load.
- A refund Stripe accepted and later failed now shows on the Dashboard, for staff with the Refunds permission, until someone marks the customer as repaid in Refunds > Failed refunds. Nothing clears it automatically: a later refund on the order may be for something else, so the list shows how much was refunded since instead. `lib/refunds/failed.ts`; `GET ?view=failed` and `PATCH` in `app/api/admin/refunds/route.ts`.
- `syncStripeRefund` accepts a refund whose order has been deleted (`RF404`) and logs it, so Stripe stops sending it.
- Opening Refund history with a search typed now clears the search. It used to keep showing orders.
- Checks: tsc 0, eslint 0 on touched files, vitest 3321/3321 (without `.claude`), all sixteen `supabase/tests/*.sql`, next build 0 with Supabase pointed at the local stack. Alert, list and Mark as repaid checked in a browser at 375, 768 and 1440 against that build, with temporary data since removed. Not tested: a real event from Stripe.

## Simultaneous refunds no longer take loyalty points twice (2026-12-27), committed locally, not pushed
- **New migration `supabase/migrations/20270112000000_refund_points_lock.sql`**, applied to local only. Apply it to prod after `20270111000000` and **before deploying this code**: without it no refund takes points back, and Stripe refund events answer 500 and are retried.
- Two part refunds on one order handled at the same moment each took the points for both. `takeBackPoints` now calls `take_back_refund_points`, which works out what is owed and takes it with the order and balance locked. The amounts are unchanged, and a refund that has failed by then takes nothing.
- The rules for how many points are taken moved from `lib/loyalty/take-back.test.ts` to `supabase/tests/refund_points.sql`, along with the code they test.
- Checks: tsc 0, eslint 0 on touched files, vitest 3315/3315 (without `.claude`), all sixteen `supabase/tests/*.sql`, next build 0 with Supabase pointed at the local stack. Against the local database, 25 orders with two refunds each sent at once, every one twice, lost exactly the 200 points they earned. Not tested: a real event from Stripe.

## Refunds made in the Stripe dashboard are recorded (2026-12-27), committed locally, not pushed
- **New migration `supabase/migrations/20270111000000_stripe_refund_sync.sql`**, applied to local only. **Apply it to prod before deploying this code**: without it every refund event answers 500 and Stripe retries it for up to three days. It adds `record_stripe_refund` and updates `finalize_refund`.
- **Switch on three events for the webhook endpoint in Stripe: `refund.created`, `refund.updated` and `refund.failed`.** `charge.refunded` and `charge.refund.updated` are not needed. Until they are on, dashboard refunds are still missed, and the reports no longer carry a note saying so.
- The webhook reads the refund back from Stripe, so late, repeated or out-of-order events give the same result. There is one row per Stripe refund id. A refund made on the Refunds page carries its own key in the refund's metadata, so its event finds the existing row, including one left pending by a timeout.
- Points and vouchers follow the Refunds page: points for the refunded share of the food, the voucher once the whole order is refunded. Points are taken on `refund.created` only, so a later update cannot take points earned since. If a step fails the webhook answers 500 and Stripe sends the event again.
- A refund that fails or is cancelled later is marked failed, comes off the order's refunded total, and its points are given back. **The voucher is not taken away again**, because the customer may have used it.
- Dashboard refunds show as issued by "Stripe dashboard", reason "Refunded in Stripe", dated when Stripe made them. An event that arrives late can therefore change the figures of a day already closed.
- A charged order the kitchen rejects is now recorded as a refund too (issued by "Kitchen"); it was missed before. It counts as a sale and a refund, net zero. Staff's choice about the voucher still applies. A released card hold is ignored, since no money was taken.
- Not backfilled: refunds made in the dashboard before the events are switched on. Before deploying, retry any refund still "pending" on the Refunds page: it was sent to Stripe without the key the webhook matches on.
- `STRIPE_DASHBOARD_NOTE` is gone from the reports and Report Builder.
- Checks: tsc 0, eslint 0 on touched files, vitest 3321/3321 (without `.claude`), all fifteen `supabase/tests/*.sql` including the new `stripe_refunds.sql`, next build 0 with Supabase pointed at the local stack. Not tested: a real event from Stripe, or the browser pages.

## Reporting audit and Marketing Overview (2026-12-27), committed locally, not pushed
- **New migration `supabase/migrations/20270110000000_site_visits.sql`**, applied to local only. It needs nothing from the two before it. Until it is on prod the site works, but no visits are counted and the visitor and order panels on Marketing Overview say they could not be loaded. The Reports pages do not need it.
- **Reports, figures that were wrong:** Sales by category (checkout does not save `menu_item_id`, so nearly every line was "Uncategorised"; it now falls back to the item name); menu value and discounts (delivery vouchers were missing from both); Expenses page and CSV (always took VAT off, while Profit & Loss uses the full amount when the shop is not VAT registered); Day End (an order charged and then cancelled counted as a sale and a cancellation, the Stripe settlement included orders with no Stripe payment, and with VAT on the expenses did not add up to net profit); any range over 1,000 rows (paging could skip or repeat rows).
- **Reports, new:** Vouchers and Loyalty reports, discounts split by source, paid extras and upgrades, points liability, and matching blocks and figures in Report Builder. They use the same document as the rest, so print, 80mm, network printer and CSV work. `isPaidSale` is unchanged.
- **Refunds made in the Stripe dashboard are still not recorded.** The webhook ignores `charge.refunded`, so net sales, points and vouchers all miss them. The reports that show money say so.
- Not separable from what is saved on an order: a promo code from a flash deal, the value of a free-item or free-delivery reward, and the uplift from Price Booster. The number of free extras uses today's menu settings.
- **New page `/admin/marketing/overview`** (permission `Marketing`): visitors, sessions, page views, orders, conversion, average order and new or returning customers for today, this week and this month; a daily, weekly or monthly trend; campaigns, promo codes, subscribers and top deals; and the live visibility checks. Those are technical checks, not a Google or AI rank.
- **Visitor counter:** `VisitBeacon` in `SiteChrome` posts to `/api/visit`, which calls `record_page_view`. No cookie and nothing stored on the device; no address is saved, only a hash salted with a value deleted the next day. So visitors are counted per day, and a week or month adds the days up. Staff, bots, admin pages, people who declined the cookie banner, and browsers sending Do Not Track or Global Privacy Control are left out. Someone who has not answered the banner **is** counted. `/cookies` and `/privacy` say this. Limits per day: 500 views per visitor, 200 visitors per network, 20,000 visitors. Rows are deleted after about 13 months.
- Conversion compares visitors only with orders placed since counting began.
- Checks: tsc 0, eslint 0 on touched files, vitest 3302/3302 (without `.claude`), all fourteen `supabase/tests/*.sql`, next build 0 with Supabase pointed at the local stack. Playwright on the production build: new `marketing-overview` passes at 1440, 768 and 375, `admin-kitchen-responsive` 7/7 with the new page added. Run that spec one project at a time: three at once made the local Auth container run out of connections and the pages logged errors.
- Checked against the local database: report sales for 2026 are £1,545.28 over 76 orders, the same as SQL. Of that, £431.79 is on orders with a Stripe payment; 63 orders have none on record. No local order has used a voucher, so the voucher figures are covered by tests only, not by real orders.

## Customer console in `/admin/customers` (2026-12-27), committed locally, not pushed
- **New migration `supabase/migrations/20270109000000_customer_console.sql`**, applied to local only. **Apply it to prod before deploying this code**: without it the page does not load and the suspension check lets every order through. It adds `internal_notes`, `is_suspended` and `tier_is_manual` to `profiles`, the audit table `customer_admin_actions`, and the search and update functions, which only the server role can run.
- The migration also replaces the table-wide read on `profiles` with a list of the nine original columns, so customers cannot read the new ones. A new `profiles` column that customers should see now needs its own `grant select`, and `select('*')` on `profiles` fails for signed-in users.
- New permission `Customers` in User Control. Owner and Admin always hold it; existing Managers do not until someone ticks it. Points and tier also need `Loyalty`, giving vouchers needs `Vouchers`, and the receipt and refund links need `Receipts` and `Refunds`. Staff accounts are listed, but only an Owner or Admin can change one, and only an Owner can change an Owner.
- Every change made in the panel, and each CSV export, is recorded with who made it. Vouchers go through the existing issuing API, so its unsubscribe rules and issue record apply.
- A tier set by hand stays, whatever the customer earns, until it is set back to "Follow lifetime points".
- Suspending blocks checkout for the signed-in account and for a guest order using its email. `items[]` is unchanged. Limits: a guest using a different email can still order, a Stripe page already open can still be paid, and if the check itself fails the order goes through and the error is logged.
- "Orders" counts everything except pending, cancelled and failed, and VIP means five or more. Spend is paid sales less refunds. Guest orders belong to no account, so they are not counted.
- The reset email uses Supabase's own template and link. `/reset-password` now also accepts that kind of link. Prod's Supabase redirect allow-list must contain the site's `/reset-password` address.
- `/admin/refunds?q=<ref>` now opens on that order. The email sending loop moved unchanged from `IssueTab.tsx` to `components/admin/vouchers/send-batch.ts`, shared by both pages.
- Checks: tsc 0, eslint 0 on touched files, vitest 3251/3251 (without `.claude`), all thirteen `supabase/tests/*.sql`, next build 0 with Supabase pointed at the local stack. Playwright on the production build: new `admin-customers` 6/6 at each of 1440, 768 and 375, `admin-kitchen-responsive` 7/7, `admin-orders`, `loyalty-rates`, `profile-grants` and `vouchers` pass. `admin-vouchers` passes 18/19: "staff without the permission cannot open it" signs in as `kitchen-e2e@chickentime.local` with the owner's test password, which was not available. The reset email was followed from the local mail catcher to a new password.
- Not tested: a real voucher email through Resend, or a reset email from the production project.

## Only an Owner can change or remove an Owner (2026-12-27), committed locally, not pushed
- No migration. `PATCH` and `DELETE /api/admin/staff/[id]` answer 403 when an Admin targets an Owner's account (role, permissions or removal). The rule is `ownerAccountError` in `lib/staff/promote.ts`. Both now answer 404 for a staff member who no longer exists.
- User Control now shows a message when a removal is refused; before, it closed the dialog and said nothing.
- Not changed: an Admin can give permissions they do not hold themselves when editing staff or inviting a new email. An Owner can still demote or remove the last Owner, themselves included.
- Checks: tsc 0, eslint 0 on touched files, vitest 3162/3162 (without `.claude`), next build 0 with Supabase pointed at the local stack. In a browser on the production build, an Admin is refused with a message when demoting or removing an Owner and can still remove other staff; an Owner can demote another Owner.

## Only an Owner can give the Owner role (2026-12-27), committed locally, not pushed
- **New migration `supabase/migrations/20270108000000_staff_permissions_server_writes.sql`**, applied to local only. It stops signed-in users writing `staff_permissions` directly; the app only writes it through the server role, so it can go to prod before or after this code. Until it is applied, an Admin can still add an Owner row straight through the Supabase API.
- Three ways in were closed: changing a role (`PATCH /api/admin/staff/[id]`), inviting a new email (`POST /api/admin/staff`), and the direct database write. Promoting an existing customer was already checked. The rule is `ownerRoleError` in `lib/staff/promote.ts`.
- Checks: tsc 0, eslint 0 on touched files, vitest 3155/3155 (without `.claude`), all twelve `supabase/tests/*.sql`, next build 0 with Supabase pointed at the local stack. In a browser on the production build, an Admin is refused with a message and an Owner succeeds.

## Admin sidebar groups and order management in `/admin/orders` (2026-12-27), committed locally, not pushed
- **No migration.** `staff_permissions.permissions` is free-form jsonb, so the two new keys need no schema change.
- New permissions in User Control: `Orders` (see the list and detail panel) and `OrdersDispatch` (move, cancel and assign; includes `Orders`). Owner and Admin always hold both. Existing Managers and Dispatchers hold neither until someone turns them on. `DispatchController` was not reused, because that would have given its holders new powers.
- New page `/admin/orders`, with `GET /api/admin/orders` and `PATCH /api/admin/orders/[id]`. The API answers 403 without the permission and 409 when the order has already moved on or the driver is not active.
- The accept, reject, status and driver code moved unchanged from the kitchen and dispatch routes into `lib/orders/transitions.ts`; `/ops` and `/admin/orders` both call it. Which step is allowed when is in `lib/orders/workflow.ts`.
- As in `/ops`, assigning a driver is what sends an order out, and only a ready delivery can be assigned. Cancelling after acceptance does not refund the card: the dialog says so and points to Refunds.
- Sidebar: ten numbered groups in `components/admin/admin-sidebar.tsx`. Kitchen Display opens `/ops?view=kitchen` and Live Dispatch `/ops?view=dispatch`, each in a new tab.
- Checks: tsc 0, eslint 0 errors on touched files, vitest 3151/3151 (without `.claude`), all eleven `supabase/tests/*.sql`, next build 0 with Supabase pointed at the local stack. Playwright: `admin-orders` at 1440, 768 and 375, kitchen-routes and kitchen-acceptance pass under `next dev`. `admin-kitchen-responsive` passes except the admin drawer test, which fails under `next dev` and passes on the production build.
- Also on the production build at 1440: `vouchers` 17/17, and switching "Manage Orders & Dispatch" on and off in User Control saves correctly. Not tested: accepting an order from `/admin/orders` with a real Stripe payment (the shared code was tested through the kitchen route in Stripe test mode).
- Found, not changed: Prev/Next on `/admin/receipts` does nothing, because `setParam` always deletes `page`.

## Order confirmation email as a receipt (2026-12-23), committed locally, not pushed
- No migration. `lib/orders/email-receipt.ts` builds the receipt from the shared ticket model; `lib/email.ts` draws it as HTML and, new, as plain text; `lib/checkout/confirmation-email.ts` loads the order, its vouchers, reward and promo code.
- A deal shows at the price paid, upgrades included, so Food Subtotal is after deal savings. The printed receipt still shows menu value and then a deal saving.
- A promo code and a flash deal are saved as one figure. The email splits them using the promotion's current value, so editing the promotion before the order is accepted could move pence between the two lines, never the total.
- Checks: tsc 0, eslint 0 on touched files, vitest 3104/3104 (without `.claude`), next build 0 with Supabase pointed at the local stack. All local orders were rendered and add up. Not tested: a real send through Resend, or in Gmail or Outlook.

## Delivery/Collection bar removed from Home (2026-12-23), committed locally, not pushed
- `components/SiteChrome.tsx` now shows the bar only under `/order` and `/deals`, deal pages included. The basket (also when opened on Home) and checkout keep their own choice. Order-mode rules and header tabs are unchanged.
- There is no `/menu` page: the header's Menu tab is `/order`.
- Checks: tsc 0, eslint 0 on touched files, vitest 3080/3080 (without `.claude`), next build 0 with Supabase pointed at the local stack. Playwright `order-mode` at 1440, 768 and 375 against `next dev`: 21 pass, 3 skipped (the staff test, which needs admin credentials).

## Several vouchers per order, targeting, delete checks (2026-12-23), committed locally, not pushed
- **New migration `supabase/migrations/20270107000000_voucher_stacking_targeting.sql`**, applied to local only. Apply it to prod after `20270106000000`, then deploy this code straight away: the new code needs its columns and `reserve_vouchers`, and the old code reads `stackable` with its old meaning.
- `stackable` now means "works with other vouchers" (on for every campaign, existing ones included). Its old meaning, "works with promo codes and rewards", moved to `combines_with_codes` with each campaign's setting kept.
- Up to 3 vouchers per order, held all or none. Rules, discount order and targeting are in the voucher design doc. `/api/checkout` takes `vouchers: [{code, source}]` and still accepts `voucher_code`; `items[]` is unchanged.
- Campaign builder: Select All / Clear All with search and a category filter, for all offer types.
- Owner/Admin-only delete was already built in `20270103000000_voucher_deletes.sql`. This adds real-database tests of the Manager 403 and of the refusal while a checkout holds a voucher.
- Checks: tsc 0, eslint 0 on touched files, vitest 3070/3070 (without `.claude`), all eleven `supabase/tests/*.sql`, next build 0 with the environment pointed at the local stack. The migration was also tried on old-style campaigns in a rolled-back transaction. Playwright at 1440, 768 and 375 against `next dev`: vouchers, admin-vouchers, new `voucher-stacking` (real database and Stripe test mode), checkout, track, account, order-mode and deal-customisation pass. Run `deal-customisation-control` one width at a time: it changes shared settings.
- Not tested: a real paid multi-voucher order or refund through Stripe, or paper print.
- Git Bash turns a Playwright filter such as `/vouchers` into a Windows path, and that spec is then silently skipped. Use `'[\\/]vouchers\.spec'`.

## Loyalty point rates set by staff (2026-12-23), committed locally, not pushed
- **New migration `supabase/migrations/20270106000000_loyalty_rates.sql`**, applied to local only. Apply it to prod before deploying this code: without the table, `/api/rewards` answers 500 and the rates card cannot load. Checkout still works and falls back to 10 points per £1.
- `loyalty_rates` is append-only: the newest row is in force and the older rows are the record of who changed the rates and when. The server role can add rows but not edit or delete them.
- Starting rates: 10 earned per £1, as before. Points per £1 redeemed start from the dearest live money-off reward, or 100 if there is none, so applying the migration makes no reward cheaper. Locally that gives 1,000, because the £1 reward costs 1,000. If prod has several money-off rewards at different rates, the cheaper ones go up. Check `/admin/loyalty` after applying it.
- Money-off (`flat`) rewards now cost value x rate, rounded up, in `redeem_reward`, `/api/rewards` and the promotions form. Their stored `points_cost` is no longer used. Percentage, free delivery and free item rewards have no fixed value in pounds, so they keep the cost typed in Promotions.
- Sums and validation (whole numbers from 1 to 10,000) are in `lib/loyalty/rates.ts`. The API is `/api/admin/loyalty/rates`: saving needs the `Loyalty` permission, and `Promotions` staff can read the rates but not the history.
- Points are still fixed on the order at checkout. Awarded points, past orders and the refund clawback are unchanged.
- Known gap: a customer with checkout open while the rate changes is charged the new cost, not the one shown. Editing a reward's cost already behaved this way.
- `supabase/tests/customer_order_reward_writes.sql` and `profiles_column_grants.sql`: their 40-point rewards are now percentage ones, since a money-off reward no longer has a cost of its own.
- Checks: tsc 0, eslint 0 on touched files, vitest 3025/3025 (without `.claude`), all ten `supabase/tests/*.sql`, next build 0 with the environment pointed at the local stack. Playwright at 1440, 768 and 375 against `next dev`: new `loyalty-rates` 3/3, checkout 30/30, account passes. `admin-kitchen-responsive` (1440 project) passes except the admin drawer test, the failure described in the next entry.

## Order types, Delivery/Collection switch, header tabs (2026-12-23), committed locally, not pushed
- **New migration `supabase/migrations/20270105000000_store_order_mode.sql`** (`store_settings.order_mode`: `both`, `delivery_only`, `collection_only`, `disabled`), applied to local only. Apply it to prod before deploying this code: without the column, checkout answers 503.
- `is_accepting_orders` stays and follows the mode; `false` still means paused. Rules live in `lib/order-mode.ts`. `/api/checkout` and the voucher check refuse a switched-off type (400, `code: 'order_mode'`). Checkout now answers 503 when settings cannot be read, instead of skipping its checks.
- The choice was invisible because only `/order` had a toggle, kept in page state, and the other cart drawers forced delivery. `lib/use-fulfillment.ts` now holds one choice for the tab, shown under the header on `/`, `/order` and `/deals`, in the basket, and at checkout.
- `/admin/settings`: "Order types" picker replaces the "Accepting orders" switch.
- Header: Deals and Menu tabs next to the logo below 1024px.
- Checks: tsc 0, eslint 0 on touched files, vitest 2974/2974 (without `.claude`), all nine `supabase/tests/*.sql`, next build 0. Playwright at 1440, 768 and 375 against `next dev`: `order-mode` 21/21; checkout, track, vouchers, addresses, signup-and-history and deal-customisation pass.
- Fails under `next dev`, in code this did not touch: `checkout-confirm` "posts the session id once" (sees 2, most likely React's development double mount; not checked on a production build), `seo-head` (known). `pwa` staff tests and the admin drawer test pass once they wait for the page to load before typing or asserting; the specs themselves were not changed. `maintenance-mode` skipped: it needs `E2E_CUSTOMER_*`.
- Not changed: the "Manual open override" switch (`is_open`) has no effect on customers or checkout. A Stripe page already open when the mode changes can still be paid.

## Six live-testing bugs fixed (2026-12-23), committed locally, not pushed
- **New migration `supabase/migrations/20270104000000_voucher_targeted_email.sql`**, applied to local only. Apply it to prod before deploying this code: the dispatcher writes the new `voucher_email_logs.error` column.
- Kitchen and dispatch: tickets show the deal's saved name from `orders.applied_deals` through `orderTicket` in `lib/orders/ticket-model.ts`. Older orders fall back to the line's own name, then to "Deal".
- Cart badge: counts basket lines by quantity (a deal is 1), not the pieces inside deals. `lib/checkout/placed-order.ts` remembers the order sent to Stripe and empties the cart once it is paid, even if the confirmation page was never reached. The cart is per tab (`sessionStorage`), as before. `/api/checkout` now also returns `orderId`.
- Loyalty: `/admin/loyalty` wrote only a history row, never `profiles.loyalty_points`. Both admin routes now use `lib/loyalty/adjust-points.ts`, and the list shows the real balance. Customer pages read it again on focus. Earlier adjustments that never reached a balance were not backfilled.
- Voucher email: one customer chosen by staff is emailed by default, opted in or not, unless they unsubscribed. Groups still need opt-in. Every send ends in a success or error message, with the mail service's reason.
- Refunds: a full refund, or partial refunds that add up to the full amount, gives the voucher back once. A smaller refund does not. Not covered: refunds made in the Stripe dashboard, and refunds made before this change.
- Logo: a dark box drawn in SVG sits behind it on the booklet preview, A5, A4 and both voucher emails.
- Checks: tsc 0, vitest 2911/2911 (without `.claude/worktrees`), all eight `supabase/tests/*.sql`, next build 0. eslint 0 except one error in `app/admin/loyalty/page.tsx` that was there before. Playwright at 1440, 768 and 375: admin-vouchers, vouchers, track, checkout, account, kitchen-acceptance, checkout-confirm and admin-kitchen-responsive pass. Not tested: a real email, a real Stripe refund, or paper.
- Build trap: empty files with code fragments for names keep appearing in the project root. One with a `}` in its extension breaks `next build` in `globals.css`. Delete that file.

## Voucher print: logo on a dark box (2026-12-23), committed as `0565571d`
- `components/admin/vouchers/voucher-print.css`: the shop's logo is partly white and vanished on the white box. The box is now `#111`, like the site and emails, and a wide logo prints up to 40mm wide instead of 22mm.
- Checks: tsc 0, eslint 0, next build 0, voucher unit tests 268/268, print and booklet Playwright tests at all three widths, with a stand-in logo. Not printed on paper.

## Reward returned when checkout is abandoned (2026-12-23), committed locally, not pushed
- `returnReward` in `lib/loyalty/award.ts` gives back the points and lets the reward be redeemed again. No migration.
- Called by the Stripe webhook on `checkout.session.expired`, and by `POST /api/checkout` when the payment page cannot be created.
- Payment pages for orders with a reward now close after 31 minutes (`VOUCHER_SESSION_MINUTES`) instead of 24 hours, so the reward returns then.
- Only orders still `pending` are touched. The ledger row uses the order's id, so repeated events return the points once. Lifetime points and tier do not change.
- **Needs the live Stripe webhook endpoint to be subscribed to `checkout.session.expired`.** Without it nothing is returned.
- Not covered: rewards lost before this change.
- Checks: tsc 0, eslint 0, vitest 2886/2886 (without `.claude/worktrees`), next build 0, and one temporary run on the local database. No real Stripe expiry was tested.

## Loyalty points taken back on a refund (2026-12-23), committed locally, not pushed
- `takeBackPoints` in `lib/loyalty/award.ts`, called by `POST /api/admin/refunds` once Stripe has refunded. No migration.
- It takes the refunded share of the food. A delivery refund takes none. It never takes more than the customer's balance.
- The ledger row is an `admin_debit` that uses the refund's id, so one refund cannot take points twice. Customers see "Order refunded".
- Lifetime points and tier do not go down: `adjust_loyalty` is built that way.
- Not covered: refunds made in the Stripe dashboard, which the app never hears about, and refunds made before this change.
- Checks: tsc 0, eslint 0, vitest 2874/2874 (without `.claude/worktrees`), next build 0, and one temporary run on the local database. No real Stripe refund was made.

## Reports and receipts: six wrong numbers fixed (2026-12-23), committed locally, not pushed
- No migration. Older orders keep what they recorded; nothing was backfilled.
- Collections: reports looked for `order_type = 'collection'`, which the database never holds. It is `'pickup'`.
- Deals: checkout now adds `boxes` and `paid` to each `orders.applied_deals` entry, and Reports reads them. `/api/track` strips both, so its response is unchanged. The checkout `items[]` shape is unchanged.
- Receipts: the total is money taken less refunds, by London days, with no 1,000-row cap. Unpaid checkouts are listed only under the "pending" filter. The CSV holds paid orders only.
- Delivery fee: slips and the receipt drawer show the stored `orders.delivery_fee`. Orders without one still have it worked out from the total.
- Auto-accepted orders now get `accepted_at` when paid, so one that is cancelled without a refund stays in sales.
- Loyalty points are credited by `lib/loyalty/award.ts` when the money is taken (payment, or kitchen Accept), not when checkout opens.
- Checks: tsc 0, vitest 2864/2864 (without `.claude/worktrees`), next build 0. eslint 0 except three errors in `app/admin/receipts/page.tsx` that were there before. Playwright at 1440, 768 and 375: checkout, vouchers, track, driver, checkout-confirm, kitchen and admin-responsive pass, with a temporary local owner that was removed. Five of those tests failed when too many ran at once and local sign-in ran out of connections; they passed on a rerun.
- Receipts search returned a 500 on every search (`id.ilike` on a uuid column). It now matches `short_ref`, with or without the #, or a full order id. Checked on the local database.
- Not started: recording each discount type separately (needs a migration), and the missing CSV, opt-in and GA4 columns.

## Vouchers: delete for owners and admins (2026-12-23), committed locally, not pushed
- Rules: "Deleting" in `docs/superpowers/specs/2026-12-22-vouchers-design.md`.
- New migration `supabase/migrations/20270103000000_voucher_deletes.sql`, applied to local only. Prod now needs eight migrations, in filename order, before this code is deployed.
- Checks: tsc 0, eslint 0 on touched files, vitest 2796/2796, next build 0, all eight `supabase/tests/*.sql` pass. `e2e/admin-vouchers.spec.ts` 48/48 at 1440, 768 and 375, without its "staff without the permission" test, which needs an account whose password was not available.
- One temporary run, not kept, on the real routes and local database as a manager, an admin and an owner. Its accounts and data were removed.
- `AdminRootGuard` was in the shared admin layout, so staff who are not owners and lack `MenuManager` got "Access Denied" on every admin page. It now guards `/admin` only. Dispatch, receipts, deal categories and deal sections had relied on it and have their own check now, and `/admin/redirect` knows every page permission. Each new admin page needs its own check: `lib/admin/entry-access.test.ts` fails without one.

## Google Business Profile menu sync (2026-12-23), pushed, switched off until the keys are set
- Saving a menu item, category or Price Booster replaces the profile's own menu through `PATCH mybusiness.googleapis.com/v4/{location}/foodMenus`. `/api/cron/google-menu` (daily, `vercel.json`) catches up by-day boosts and failed pushes. Sold-out items and hidden categories are left out; an empty menu is never sent.
- Off until these are set in Vercel production: `GOOGLE_BUSINESS_CLIENT_ID`, `GOOGLE_BUSINESS_CLIENT_SECRET`, `GOOGLE_BUSINESS_REFRESH_TOKEN`, `GOOGLE_BUSINESS_LOCATION` (`accounts/N/locations/N`), `CRON_SECRET`.
- Blocked on Google: API access needs a profile verified for 60 days, and the owner verified a few days before 2026-12-23. Request not sent. Cloud project `chicken-time-menu-sync` (number 595548627013) exists. Form: https://support.google.com/business/workflow/16726127. Never run against the real API.
- The profile's own menu holds 21 hand-entered items; the owner wants no more manual entry. The first sync replaces them.
- Code: `lib/seo/google-food-menu.ts`, `lib/seo/google-food-menu-server.ts`.

## Combined master: vouchers, checkout pricing and customer write locks (2026-12-23), local only, not pushed
- Merged `claude/vigilant-elbakyan-9ca8e1` (which contains `claude/wizardly-boyd-9e7f13`) and `claude/nice-meninsky-88bbb7` into master.
- Prod needs seven migrations, in filename order, before this code is deployed: the list is in the pre-go-live checklist in the vouchers spec.
- Checks on the combined code: tsc 0, eslint 0 on touched files, vitest 2740/2740, next build 0, all seven `supabase/tests/*.sql` pass. Playwright at 1440, 768 and 375: checkout 10/10, vouchers, marketing-consent and profile-grants 18/18, admin-vouchers 15/15. The seven migrations also ran in order on a scratch database and gave the same grants as local.
- One temporary run, not kept, through the real routes with a local stand-in for Stripe: sign-up, welcome voucher, claim, opt-in on and off, checkout with a voucher, webhook, voucher spent, points added.
- Fixed after the merge: with manual capture, an order stayed `pending` and unseen by the kitchen if the customer closed the tab after paying. The webhook now checks the card hold itself. Tested with a stand-in for Stripe, not a real payment.
- Not tested: real Stripe, real email.

## Vouchers, Phase 5: booklets, A5/A4 print, booklet email, analytics (2026-12-23), committed locally, not pushed
- What was built and why: "Built in Phase 5" in `docs/superpowers/specs/2026-12-22-vouchers-design.md`.
- New migration `supabase/migrations/20270102000000_voucher_booklets.sql`, local only. Prod needs all five voucher migrations, in order, before this code is deployed.
- Checkout route and UI, the flash-deal files and `profiles` policies are untouched.
- Checks: tsc 0, eslint 0 on touched files, vitest 2712/2712 (without `.claude/worktrees`, which holds another branch), next build 0, all five SQL test files pass. `e2e/admin-vouchers.spec.ts` 15/15 at 1440, 768 and 375, including PDF page counts and sizes; `e2e/vouchers.spec.ts` 14/14 at 1440 and 375; `e2e/marketing-consent.spec.ts` 3/3 at all three.
- Real local run through the API: a 5,000-code booklet batch showed in 13 seconds, and longest-allowed text fits every strip. Its data was removed.
- Not tested: a real booklet email, a sheet on real paper, or a QR code scanned with a phone (its modules are checked against the `qrcode` library).
- Other specs at 1440, failing in code this phase did not touch: the ones listed under Phase 4.5, plus `admin-marketing` "invalid social link", which expects an error before the field is left while the form shows it afterwards.
- Build trap again: an empty stray `route.fulfill(answer({` in the project root broke the build and was moved out. `{` in a file extension breaks it as well as `[`.
- Next: the pre-go-live checklist in the spec.

## Orders and rewards: customers can no longer write them (2026-12-22), committed locally, not pushed
- Reproduced on local through a customer's own session: setting `total_amount`, status, refund and payment columns on their own order; inserting an order as `pending_approval`, which the kitchen would see as waiting to be accepted; adding free lines to an order; inserting an unused `unlocked_rewards` row, or resetting `used_at` on a spent one, so that `redeem_reward` charged 0 points.
- No app code writes `orders`, `order_items` or `unlocked_rewards` as the signed-in user, staff included (also checked on `origin/master`). Every write goes through a server route with the service role.
- New migration `supabase/migrations/20270101000000_customer_order_reward_writes.sql`: takes insert, update, delete and truncate on the three tables away from `anon` and `authenticated`, drops the unused write policies (including `kitchen: update status`), and makes the rewards policy read-only. Applied to local only; **not on prod**, user applies. No app code changed. It needs none of the other pending migrations, but `db push` applies them in order.
- Any future browser-side write to these tables will fail with 42501. Add a server route instead.
- Checks: all six `supabase/tests/*.sql` pass, tsc 0, eslint 0 on touched files, vitest 2663/2663, next build 0. Playwright at 1440, 768 and 375: checkout, track, account, addresses, kitchen-acceptance, driver-dashboard, ops-keep-alive, signup-and-history and `profile-grants` (now also checks these tables) pass, apart from the `addresses` address book and `signup-and-history` declined order failures already listed below.
- A temporary spec, not kept, also passed on the real routes: kitchen status, dispatch assign, kitchen delivery, kitchen reject, realtime on a customer's own order, and `/api/account/close` with an order and a reward.
- Not run: `kitchen-routes` and `checkout-confirm`, which need a Stripe test key, so card capture on Accept and paying at checkout were not exercised.

## Profiles: customers can no longer set their own loyalty points (2026-12-22), committed locally, not pushed
- Reproduced on local: a signed-in customer could update `loyalty_points`, `lifetime_points_earned` and `current_tier_id` on their own `profiles` row through the API. The row policies only checked whose row it was.
- New migration `supabase/migrations/20261231000000_profiles_column_grants.sql`: customers may insert and update only `id`, `full_name`, `phone` and `address`. Applied to local only; **not on prod**, user applies. No app code changed, and it depends on none of the voucher migrations, so it can go to prod at any time.
- `id` is allowed because the account page saves with an upsert, the only place the app writes `profiles` as the customer. Points are written only by the server (service role) and still work.
- A column added to `profiles` later is read-only for customers until it is granted.
- Checks: all five `supabase/tests/*.sql` pass, tsc 0, eslint 0 on touched files, vitest 2663/2663, next build 0. New `e2e/profile-grants.spec.ts` (real sign-up, profile edit, refused points change) and `marketing-consent.spec.ts` pass at 1440, 768 and 375.
- Three older specs still fail, and fail the same way with the old grants: `account` history search, `addresses` address book, `signup-and-history` declined order.
- **Found here, fixed above:**
  - `unlocked_rewards`: a customer can insert their own unused row, and `redeem_reward` then gives them the reward for 0 points.
  - `orders`: a customer can update their own order, including `total_amount`. The policy limits no columns.

## Vouchers, Phase 4.5: marketing opt-in and one-click unsubscribe (2026-12-22), committed locally, not pushed
- What was built and why: "Built in Phase 4.5" in `docs/superpowers/specs/2026-12-22-vouchers-design.md`.
- New migration `supabase/migrations/20261230000000_marketing_consent.sql`, local only. Prod needs all four voucher migrations, in order, before this code is deployed.
- Existing customers start opted out, so group emails reach nobody until people opt in. Wallet-only issuing is unaffected.
- Optional env `UNSUBSCRIBE_SECRET` signs the links; without it the Supabase service-role key does. Set it before the first real email, so that rotating the service-role key does not break old links.
- Checkout route and UI, and the flash-deal files, are untouched. The privacy page now describes voucher emails.
- Checks: tsc 0, eslint 0 on touched files, vitest 2663/2663, next build 0, four SQL test files pass. At 1440, 768 and 375: `e2e/marketing-consent.spec.ts` 3/3 (real local accounts), `e2e/admin-vouchers.spec.ts` 11/11 (stubbed routes). Not tested: a real email, or a real Gmail/Yahoo unsubscribe.
- Older specs that fail in code this phase did not touch: `signup-and-history` declined order, `addresses` address book, `seo-head` (`/terms` canonical, `/about` title), `maintenance-mode` ("preview page" link; the closed-shop checks before it pass). `seo-routes` robots fails only when the server is not on port 3000.
- Found, not changed: `authenticated` may update every column of its own `profiles` row, so a customer could set their own `loyalty_points`. Fixed above.

## Vouchers, Phase 4: admin, issuing, bulk email, inspector (2026-12-22), committed locally, not pushed
- What was built and why: "Built in Phase 4" in `docs/superpowers/specs/2026-12-22-vouchers-design.md`.
- New migration `supabase/migrations/20261229000000_voucher_admin.sql`, local only. Prod needs all three voucher migrations, in order, before this code is deployed.
- New staff permission `Vouchers`. Owners have it; tick it for anyone else who needs the page.
- Checkout route and UI, and the flash-deal files, are untouched. `lib/email.ts` `send()` now also reports a dry run and an uncertain result.
- Checks: tsc 0, eslint 0 on touched files, vitest 2638/2638, next build 0, all three `supabase/tests/voucher*.sql` pass. `e2e/admin-vouchers.spec.ts` 10/10 at 1440, 768 and 375; `e2e/vouchers.spec.ts` 14/14 at 1440. Those specs stub the voucher routes.
- Real local run, email in dry run: 1,200-code print batch, full CSV, group issue, overrides and batch revoke all worked; its data was removed. Not tested: a real email.
- Marketing consent and unsubscribe: added in Phase 4.5.
- Next build trap: an empty stray file with `[` in its name in the project root (left by a mis-parsed shell command) breaks Tailwind's scan and the build. Delete it.

## Vouchers, Phase 3: welcome offer, wallet, checkout UI, give-back (2026-12-22), committed locally, not pushed
- What was built and why: "Built in Phase 3" in `docs/superpowers/specs/2026-12-22-vouchers-design.md`. No new migration; the Phase 1 and 2 migrations are still **not on prod** and must be applied before this code is deployed.
- `/api/checkout` `items[]` and `/api/track` are unchanged. Kitchen and dispatch order lists gained `has_voucher`.
- Checks: tsc 0, eslint 0 on touched files, vitest 2542/2542, next build 0. `e2e/vouchers.spec.ts` 14/14 at 1440, 768 and 375 (the two staff tests need `E2E_ADMIN_*`).
- Real local smoke, email in dry run: sign-up issued the voucher and its email, paper claim, picker reasons and checkout preview all worked. Not tested: a real email, or paying a voucher order through the new UI.
- Four older specs fail when `E2E_CUSTOMER_*` is a fresh account. `account.spec.ts` hero and history search need the seeded customer (1,450 points, past orders). `addresses.spec.ts` address book and `signup-and-history.spec.ts` declined order have assertions that do not match markup this phase did not touch.
- Found, not changed: `auto_promo_code` is sent by checkout but never read by the server, while the total shown subtracts it.
- Next: Phase 4, `/admin/vouchers`.

## Vouchers, Phase 2: checkout, Stripe, webhooks, reinstate (2026-12-22), committed locally, not pushed
- Migration `supabase/migrations/20261228000000_voucher_checkout.sql`: attempt limiter, and `reinstate_voucher` now also closes a hold whose payment report has not arrived. Local only; **not on prod**, user applies it together with `20261227000000`.
- `POST /api/vouchers/validate`: takes the checkout body fields plus `voucher_code`. 200 `{valid, discountPence, appliesTo, ...}`, 422 `{valid:false, reason, error, ...}` (reasons in `lib/vouchers/refusals.ts`), 429 with `Retry-After`. Checkout uses the same limiter, or it could be used to guess codes.
- `POST /api/checkout`: optional `voucher_code`, `voucher_source`; `items[]` is unchanged. Pricing moved unchanged to `lib/checkout/price-basket.ts`, shared with validate.
- Stripe: voucher sessions expire after 31 minutes, inside the 35-minute hold (Stripe refuses anything under 30 minutes by its own clock). `completed` commits, `expired` releases; a database failure returns 500 so Stripe retries.
- A customer who backs out and retries has their old Stripe session closed first, then their hold is freed and reused.
- `reinstate_voucher` (default true) on kitchen reject and dispatch `cancel`; the response has `voucher_reinstated`. The checkbox itself is UI, still to build.
- Before go-live: the Stripe webhook endpoint must be subscribed to `checkout.session.expired`.
- Checks: tsc 0, eslint 0 on touched folders, vitest 2517/2517, next build 0, both `supabase/tests/voucher*.sql` pass. Playwright checkout/confirm/kitchen specs: 36 passed, 42 skipped (the kitchen specs need E2E sign-in details). 10 parallel reserves on a one-use code gave 1 hold; 20 parallel guesses gave 5 attempts.
- Smoke test on the built server with Stripe test mode: validate, limiter, checkout and retry takeover work. Not tested: real Stripe webhook delivery (handler covered by unit tests).
- Pre-go-live checklist and two older hardening items (order stuck at `pending` on tab close; browser-supplied deal price): end of `docs/superpowers/specs/2026-12-22-vouchers-design.md`. Each needs its own branch before go-live.
- Next: Phase 3 [ui].

## Vouchers, Phase 1: database and pricing foundation (2026-12-22), committed locally, not pushed
- Spec, deviations and remaining phases: `docs/superpowers/specs/2026-12-22-vouchers-design.md`.
- Migration `supabase/migrations/20261227000000_vouchers.sql` (additive: 7 tables, RLS, 6 service-role-only functions). Applied to local only; **not on prod**, user applies. The same local run also applied `20261226000000_push_subscriptions.sql`.
- `lib/vouchers/`: `code.ts` (Luhn-12), `evaluate.ts` (discount or refusal reason), `identity.ts` (phone/household keys). Nothing imports these yet, so the live site is unchanged.
- Checks: `supabase/tests/vouchers.sql` passes; 12 parallel reserves on a 3-use code gave exactly 3 holds; tsc 0, eslint 0 on `lib/vouchers`, vitest 2476/2476, next build 0. Playwright not run (no UI or route change).
- Next: Phase 2 [code], checkout wiring. Stacking and time-window decisions are approved, at the end of the spec.

## Checkout shows deals that loose items complete (2026-12-23), pushed
- `/api/deals/quote` accepts `match_loose` and matches loose items against the live deals, as `/api/checkout` already did. The page lists each deal as a deduction.
- This is the part of local `7974ae49` that works without the voucher code. Merged into local `master` with the `7974ae49` version kept.

## Google promotions feed (2026-12-23), pushed
- `/feeds/google-promotions.xml` lists live bundle deals as Google promotions on their main menu item, because checkout takes the deal saving off when the items are added separately. The saving comes from `matchDeals`.
- The product feed now holds the menu plus only the deals that cannot be a promotion: items not sold on the menu, a saving under 5% (and under £4), or a title over 60 characters.
- Promotion ids change with the saving and every 180 days, because Google does not allow an approved id to be reused.
- Code: `lib/seo/promotions-feed.ts`, `lib/seo/merchant-feed-server.ts`.

## Installable PWAs, live verification (2026-12-15) — `f20f30f6` pushed to master
- Polish commit `f20f30f6` (on top of Phase 2 `5dccfef4`):
  - Audio is created/resumed only during *transient* activation (`navigator.userActivation.isActive`, or inside our own click/key handler). Sticky activation no longer counts.
  - All 4 manifests list `screenshots` (wide 1280x720 + narrow 540x960) from `GET /api/pwa-screenshot?app&form=wide|narrow[&v]`. Strict parse, sharp, in `PWA_PUBLIC_PATHS`.
  - "Push Blocked" tap opens a dismissible hint (Incognito / Site Settings).
  - Driver header keeps only name + Sign out; Install/Push/Sound/Refresh moved to the LIVE row.
  - Gate: tsc 0, eslint 0 on touched files, vitest 2454/2454, next build 0.
- Live checks on newchickentime.com:
  - Manifests (Obscura, signed out): all 4 list both screenshots; all 8 PNGs return 200 `image/png` at the declared sizes.
  - `/kitchen` and `/driver/dashboard` (user's signed-in Chrome, AudioContext instrumented):
    - 0 contexts created or resumed after load + focus/visibilitychange + 8–10 s of polling.
    - Exactly 1 created on tapping Sound, with `userActivation.isActive=true`.
    - No console messages captured. The console reader starts after page load, so the counter is the stronger evidence.
  - Driver header at 375px:
    - Measured with the page container forced to 375px, because the Chrome window would not resize.
    - No overflow, name/subtitle not clipped, buttons 44px; controls wrap to their own line under the LIVE badge.
    - Real phone not checked.
- Still unverified (needs the user):
  - Push Allow + "Push On" per role. Notification permission was `default`, so the Push Blocked hint was not seen live.
  - Real push delivery.
  - Device installs (Windows/Android/iOS).
  - Real-card order → accept → assign → delivered alert loop, and refund netting to £0.00.
  - Test each role in its own browser/profile (one push row per browser).

- Supabase (2026-12-16):
  - `npx supabase db push --remote` reports "Remote database is up to date", so `20261226000000_push_subscriptions.sql` is on prod.
  - `c0367693` renamed the deprecated `[auth.email]`/`[auth.sms]` `enable_signup` keys to `enabled` (values kept) plus `[inbucket]` → `[local_smtp]`; CLI warnings gone.
- Supabase CLI decision: **stay on 3.4.0** (user's call).
  - `npx supabase` uses the npm `supabase` package (not a project dependency), whose `latest` is 3.4.0; v3.6.0 exists only on GitHub releases (`npx supabase@3.6.0` → `ETARGET`).
  - The "new version v3.6.0 available" notice is harmless; upgrade once npm `latest` moves.
  - A separate old binary `C:\Users\Administrator\bin\supabase\supabase.exe` (v2.113.0) is on PATH for bare `supabase`. Always use `npx supabase`.

## Installable PWAs, Phase 2: Web Push + audio + /ops scope (2026-12-15) — pushed (`5dccfef4`)
- Migration `supabase/migrations/20261226000000_push_subscriptions.sql` (`npx supabase db push --remote`; user applies). Additive only: `push_subscriptions` (unique endpoint, role check admin/kitchen/driver/customer, user_id/driver_id/order_id FKs on delete cascade), RLS on with no policies, revoked from anon/authenticated.
- Env (Vercel, user sets): `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, optional `VAPID_SUBJECT` (default `mailto:orders@newchickentime.com`). Generate with `npx web-push generate-vapid-keys`. Without keys everything is a silent no-op and the toggles are hidden.
- Audio: `lib/kitchen/audio.ts` never creates/resumes an AudioContext outside a live gesture (tightened in `f20f30f6`, see above). Gesture listeners are pointerup/keydown/click (not touchstart/pointerdown). Click handlers call `unlockAudioFromGesture()`. Sound toggles relabelled **Sound On/Off** (kitchen + driver, speaker icon); push is **Push On/Off** (bell).
- /ops scope: `lib/ops/scope.ts` `boardNavLinks()` hides Dispatch Board / Admin (kitchen) and Back to Admin / Kitchen (dispatch) inside `/ops`; unchanged on `/kitchen` and `/admin/dispatch`.
- Server: `lib/pwa/web-push.ts` (`notifyStaffNewOrder`, `notifyDriverAssigned`, `notifyCustomerOrderStatus`, `pushForOrderUpdate`, `schedulePush` = `after()` + catch + 8s cap; 404/410 rows deleted). Pure rules in `lib/pwa/push-subscription.ts` (endpoint host allow-list = FCM/Mozilla/WNS/Apple, SSRF guard), `lib/pwa/push-access.ts` (admin = Dashboard|Fleet, kitchen = opsAccess, driver = Driver + active drivers row).
- Routes: `GET /api/push/status` (public, public key only), `POST|DELETE /api/push/subscribe` (staff via getUserPermissions; customer via order UUID like /track/[id], live orders only, never overwrites a staff device row). Auth sweep now covers `app/api/push` (status allow-listed).
- Triggers (all after the response): `markPaid` (webhook + redirect confirm, only the call that flipped the row) → staff; kitchen accept → customer "preparing"; kitchen PATCH, dispatch PATCH → assigned driver + customer status; driver delivered, kitchen delivery delivered → customer.
- Admin alert opens `/admin/redirect` (there is no `/admin/orders` page). One push row per device: a customer device follows one order at a time.
- UI: `components/pwa/PushToggleButton.tsx` (+ `lib/pwa/push-client.ts`) in kitchen live row, dispatch status row (kitchen role in /ops, admin otherwise), admin sidebar, driver header (icon only), `/track/[id]` "Get live order updates" on live orders; iOS Safari non-standalone shows "Add to Home Screen first to enable alerts".

## Installable PWAs, Phase 1 (2026-12-15) — no migration
- **Four apps, one domain** (`lib/pwa/apps.ts` is the single table): Chicken Time (`/manifest.webmanifest`, id `/?app=customer`, start `/deals?source=pwa`, scope `/`), CT Admin (`/admin/...`, scope `/admin`), CT Kitchen (`/ops/...`, scope `/ops`), CT Driver (`/driver/...`, scope `/driver`). Manifests are route handlers (`app/**/manifest.webmanifest/route.ts`) reading `store_settings.logo_url` for the icon `?v=`. No store-name column exists, so the description uses `SITE_NAME`.
- Layout metadata (`pwaLayoutMetadata` / `pwaMetadata`): root = customer; `app/admin/layout.tsx`, `app/ops/layout.tsx`, new `app/driver/layout.tsx` and `app/kitchen/layout.tsx` (installs CT Kitchen) replace `manifest` + `icons` + `appleWebApp`, so each page has one manifest link.
- `GET /api/pwa-icon?app&size=192|512(|180 apple)&purpose=any|maskable[&v]`: strict parse (400 otherwise), sharp, opaque `#0f0d0d`, logo via `loadLogo` (same SSRF allow-list), default icon from disk or, if the file did not ship with the function, fetched from the site. Staff badges drawn as 5×7 pixel glyphs (no fonts on the server). Maskable keeps logo + pill in the 80% safe circle.
- `/sw.js` is `app/sw.js/route.ts` (source in `lib/pwa/service-worker.ts`), not `public/sw.js`: a public file cannot carry `no-cache, no-store, must-revalidate` without next.config. Caches only `/offline` (self-contained HTML route), answers failed navigations with it, push/notificationclick stubs for Phase 2. Registered by `components/pwa/PwaBootstrap.tsx` (production only).
- Proxy/gate: PWA paths in `PWA_PUBLIC_PATHS` are always allowed in maintenance, skip identity lookup, and never redirect to sign-in (manifests under /admin etc. are fetched without credentials). `/ops` added to protected + session-sensitive prefixes. robots disallows `/ops`, `/offline`.
- `/ops`: `lib/ops/access.ts` (Kitchen → kitchen board, Fleet → dispatch board, owners both; 401/403 → AccessDenied). `components/ops/OpsBoard.tsx` mounts the existing `app/kitchen/page` and `app/admin/dispatch/page` components under a switcher (`?view=`); a `transform` stage makes their `fixed inset-0` shells fill the area under it.
- Install: `components/pwa/InstallAppControl.tsx` (Chrome/Edge one tap via held `beforeinstallprompt`, Safari iOS/Mac step modal, hidden when standalone), footer link, `InstallAppPrompt` strip in page flow under the header (hidden on /checkout, /track), admin sidebar, kitchen/dispatch status rows, driver header.
- Start Shift: `lib/ops/shift.ts` + `components/ops/StartShiftToggle.tsx` on kitchen and dispatch (so also /ops): unlock audio + chime + wake lock, re-acquired on visibilitychange; unsupported → sound only.
- Not done: real-device install checks (iOS/Android/Windows/macOS), printing receipts from inside /ops.

## AI Campaign Studio (2026-12-15) — pushed (`1d3162c5`)
- **Migration first:** `supabase/migrations/20261225000000_marketing_campaigns.sql` (new `marketing_campaigns` table only; public SELECT RLS, no write policies — service role via admin API). User runs `npx supabase db push --remote` before deploying this code.
- **Stale image root cause:** the old Social Share Preview image was bound only to the site-wide `default_og_image_url`, so picking a deal/item never changed it, and a shared `/deals/<id>` link always carried that same og:image (page metadata passes the default). Uploads elsewhere reuse fixed paths with upsert (`brand/logos/logo`), so the URL never changes and browsers/CDN keep the first picture. Fix: visual state is keyed to the target (`shareImage()` in `lib/marketing/campaigns.ts`, ignores a visual picked for another deal/campaign), every campaign upload/generation gets a new `marketing-campaigns/<Date.now()>-<uuid>.<ext>` URL in the `brand` bucket (`upsert: false`), `<img key={url}>`, and each campaign has its own `/c/<slug>` og card.
- `/admin/marketing`: Promo Link & QR, AI Social Post Writer and Social Share Preview replaced by `CampaignStudio` (target + tone + platforms + text/image model → Build with AI → photo/upload/FLUX, WhatsApp/Facebook/X preview, per-platform copy tabs, save → link/QR/image, saved shelf). Default share card kept, collapsed. Old `social-post` AI route kept (unused by UI).
- `lib/ai/deepinfra.ts`: text/image model allow-lists (`DEEPINFRA_MODEL`, `DEEPINFRA_IMAGE_MODEL` overrides), `generateImage` (35s, b64_json or url). FLUX-1.1-pro is in the brief's allow-list but not in DeepInfra's current docs — may 502 if retired.
- Routes (all `requireMarketing` first): `campaigns` GET/POST, `campaigns/[id]` PATCH/DELETE, `campaigns/upload-image`, `ai/campaign-pack`, `ai/generate-image`. Public `app/c/[slug]` (200 card, client `router.replace` to tagged target; `/c/` allowed in maintenance gate; noindex).

## Latest session (2026-12-11) — all pushed to master, Vercel auto-deploys
- **`cc321e99` Overnight opening hours.** One Europe/London helper in `lib/store-status.ts` (`openShiftAt`, `isOvernight`, `validateBusinessHours`, `groupHours`); yesterday's past-midnight shift honoured. Checkout scheduled slots via `generateScheduleSlots` / `validateScheduledFor` (`lib/utils/schedule-utils.ts`). Admin settings allow close < open ("Next day" badge), reject open === close. Footer + /contact read grouped hours from `store_settings` (fake fallbacks removed); llms.txt adds "(next day)". Owner to-do: prod hours still 00:00–23:59 every day.
- **`cbdb2c26` Google Merchant Center feed** at `/feeds/google-merchant.xml` (`lib/seo/merchant-feed.ts` pure, `merchant-feed-server.ts`, route in `app/feeds/google-merchant.xml/`). RSS 2.0 + `g:`; storefront Price Booster prices; skips no-https-photo (stock `FALLBACK_IMG` counts as none) and £0; links items to `/order`, deals to `/deals` (detail pages are client-rendered). 503 on DB error. robots allows it even when AI search bots blocked. Visibility page has feed card + `merchant-feed` audit check. Brand = `SITE_NAME` (no store-name column). Locally 82 items in, 32 deals out (no real photos), 3 items without description.
- **`77b53ab8` `/refund-policy`** (`components/legal/RefundPolicyContent.tsx`): no returns on fresh food, cancel before kitchen accepts, missing/wrong items same day, Stripe refunds 5–10 working days. Contact from store settings (marketing overrides first). Footer link, sitemap, robots. Shop should review wording before Merchant Center review.
- **`a03c9080` Audit link fix.** Menu Manager is `/admin` (no `/admin/menu` page). Audit Fix links now `/admin` or `/admin/deals`; merchant check names up to 5 items per reason + "and N more". Regression test `lib/marketing/visibility-audit-links.test.ts` checks every `/admin` link maps to `app/**/page.tsx`.
- Gate at `a03c9080`: tsc 0, eslint 0 on touched files, vitest 2120/2120, next build 0. Playwright NOT run this session.
- Uncommitted, deliberately: `.impeccable/config.json` (hook false-positive suppression), plus the long-standing local-only files listed under Blockers.

## Promote existing customer to staff (2026-12-11)
- Cause of the old failure: `POST /api/admin/staff` always called `inviteUserByEmail`, which Supabase refuses for an email that already has an `auth.users` row (customer). Staff access is read only from `staff_permissions` (by email); no `app_metadata`/`profiles` role exists.
- Now: email already in `staff_permissions` → 409 "This email is already a staff member — edit their role in the staff list instead". Existing auth user without staff row → 409 `{ code: 'EXISTING_CUSTOMER', customerName, email }`, nothing written; with `confirmPromote: true` → insert `staff_permissions` (linked `user_id`), role `driver` also gets `Driver` permission and an active `drivers` row (re-activates an existing one), Resend email `sendStaffAddedEmail` (`lib/email.ts`). Auth user, profile, orders untouched. Rules in `lib/staff/promote.ts`.
- Promote path only: non-owner cannot grant `owner` or any permission they lack → 403. Brand-new invites unchanged (an admin can still invite an owner there: follow-up). GET/POST now 401 when signed out (was 403); `[id]` route unchanged.
- UI: inline confirm in the invite modal (Promote to Staff / Cancel, 44px), toast on success. Not visually checked (needs admin login). No migration.
- Fixed after: `/forgot-password` (sends `resetPasswordForEmail`, same reply whether or not the account exists) and `/reset-password` (browser client exchanges the link `?code`, then `updateUser({ password })`, min 8, then role-based redirect). Both allowed in maintenance mode, disallowed in robots. Account page "reset password" now also lands on `/reset-password` (was `/account`, which had no way to set one). Rules in `lib/auth/password-reset.ts`. Redirect host must match the Supabase Site URL (prod: check newchickentime.com is the Site URL or in Redirect URLs). Checked locally: request → 200, no overflow at 375/768/1440; clicking a real email link end-to-end NOT tested.

## Current: Marketing Tools (2026-12-10)
- **Part 1 LIVE.** Commits 7dfe62bf..52dfeea2 pushed to master; Vercel prod `dpl_6wSDsFkmNsJH5gZpHfN2hCCzSVFq` READY (52dfeea2). Migration `supabase/migrations/20261224000000_marketing_tools.sql` applied to prod by user.
  - Sidebar "Marketing Tools" (after Reports, before Access): `/admin/marketing` (Social & Tracking), `/admin/marketing/seo` (existing SEO + Business tabs), `/admin/marketing/visibility` (shell).
  - `Marketing` staff permission (owners always pass; no StoreSettings fallback). Guard `lib/marketing/require-marketing.ts`; sweep `lib/marketing/route-guard.test.ts`.
  - `marketing_settings` extended additively (socials, whatsapp_*, tiktok_pixel_id, og_title/og_description, seo_* titles/descriptions, business_summary, service_areas, allow_ai_search_bots, allow_ai_training_bots, llms_txt_enabled). Socials sync with `same_as` (`syncSameAs`). New `marketing_faqs` table (empty, not seeded from faq jsonb).
  - Reused instead of new columns: `serves_cuisine` (spec cuisine_types), `gsc_verification`, `default_og_image_url`, `price_range`.
  - Storefront: social icons (Footer, Contact), floating WhatsApp (`lib/marketing/floating-whatsapp.ts` offsets), root `generateMetadata` (unstable_cache, tag `marketing-settings`, revalidate 300), UK cookie consent + consent-gated GA4/GTM/Meta/TikTok, events PageView/AddToCart/InitiateCheckout/Purchase (`lib/marketing/pixel-events.ts`), footer "Cookie settings" reset.
  - Tests: 1997 vitest passing. Playwright + admin-page visual check NOT run (needs login).
- **Part 2 shipped (SEO, AEO & GEO + AI Visibility Check).** No migration. Pushed to master for Vercel redeploy.
  - Endpoints: `app/robots.ts` (`lib/seo/robots.ts`: private disallow list repeated in every UA group; AI search bots open by default, training bots blocked by default, both toggleable), `app/sitemap.ts`, `app/llms.txt/route.ts` (`lib/seo/llms-txt*.ts`, live boosted menu + deals + published FAQs; 404 when `llms_txt_enabled` off).
  - JSON-LD: site-wide `FastFoodRestaurant` in root layout (adds `logo`, `areaServed` from `service_areas`); Menu on /order unchanged; `FAQPage` + `<details>` FAQ on /contact from `marketing_faqs` (legacy `faq` jsonb used only while table empty).
  - Page copy: `seo_home_*`/`seo_deals_*`/`seo_menu_*` win over `seo_overrides` (`withPageCopy`). Home/deals have `generateMetadata`. Prod with no env falls back to `CANONICAL_SITE_URL` https://newchickentime.com.
  - Admin `/admin/marketing/seo`: new "Search & AI" tab (SeoGeoForm: meta tags + snippet preview, GEO profile, crawler/llms toggles; FaqManager: CRUD, reorder, publish, starter drafts, legacy import). Business tab lost price range/cuisines/FAQ (moved).
  - Admin `/admin/marketing/visibility`: live 15-check audit (`lib/marketing/visibility-audit*.ts`, `GET /api/admin/marketing/visibility-audit`), Verify Externally card.
  - APIs: `/api/admin/marketing/faqs`, `faqs/[id]`, `faqs/reorder`, `faqs/starter`, `visibility-audit` — all `requireMarketing` first.
  - Verified: tsc 0, eslint 0 on touched files, vitest 2066/2066, next build 0; local browser check of robots/llms/admin pages at 375/768/desktop zero overflow. Playwright suite NOT run.
  - Owner to-do on prod: confirm `NEXT_PUBLIC_SITE_URL` = https://newchickentime.com (audit flags mismatch), fill business summary/service areas, add/publish FAQs, re-run audit.
- **Part 3 shipped (AI Marketing Assistant, DeepInfra).** No migration. Admin-only; no storefront AI.
  - `lib/ai/deepinfra.ts` (server-only fetch to DeepInfra OpenAI endpoint, 25s abort, max_tokens 800, fence-tolerant `extractJson`, `isDeepInfraConfigured`; env `DEEPINFRA_API_KEY`, optional `DEEPINFRA_MODEL`, default Llama-3.3-70B-Instruct-Turbo). `lib/ai/marketing-prompts.ts` (pure: facts block, no-invention rules, input/reply validation). `lib/ai/marketing-context-server.ts` (live store/marketing settings, boosted deals + menu).
  - APIs (all `requireMarketing` first, covered by the route sweep): `GET /api/admin/marketing/ai/status`, `POST ai/social-post`, `POST ai/seo-draft`. Missing key → 503 calm message; timeouts 504; bad reply 502. Nothing is saved by AI routes.
  - UI: "AI social post writer" card under Promo link & QR on `/admin/marketing` (deal/menu item + platform + tone + goal → editable fields → Copy post, optional tracked link). "Draft with AI" on Meta tags, GEO summary, FAQ manager (drafts → "Review & add" editor). Unset key → "AI Assistant ready — add DEEPINFRA_API_KEY…" note, buttons disabled.
  - Footer/contact hours part of the brief was already done in `cc321e99` (no change).
  - Owner to-do: add `DEEPINFRA_API_KEY` in Vercel env (Production) and redeploy. Admin E2E + live DeepInfra call NOT run (no E2E creds/key locally).
- Known leftovers (accepted): AddToCart missed on hard load to /order after builder pages; Purchase retry cap 10s; GTM-only needs History Change trigger; TikTok history auto-tracking unverified.

## Goal
Finish Kitchen Auto-Accept (ON/OFF) with Stripe manual capture + `/account` grouped order display, commit local checkpoints, and continue the dark hospitality UI upgrade across remaining storefront pages.

## Next steps
- [review] Review `git status` and create clean local commits on `master` (do not push) before starting the next page redesign.
- [ui] Upgrade remaining storefront pages (`/`, `/order`, `/contact`, `/about`) to match the dark hospitality design system (`#0f0d0d` / `#171515`, crimson `#E4002B`, gold `#FFC72C` for loyalty only).
- [test] `e2e/admin-marketing.spec.ts` was not re-run after the `next start` switch: its 27 earlier failures were 60s `networkidle` timeouts and it still contains periodic polling waits. Re-run it against `npx next start`.
- [test] Use the right principal per spec: `e2e/admin-marketing.spec.ts` needs an **owner** account (`E2E_ADMIN_EMAIL` / `E2E_ADMIN_PASSWORD`), while `e2e/kitchen-acceptance.spec.ts` needs a **Kitchen**-permission staff account and `e2e/account.spec.ts` / `e2e/checkout.spec.ts` need a customer. A staff-only account is correctly Denied here. Local fixtures: `admin-e2e@chickentime.local` (owner), `kitchen-e2e@chickentime.local` (Kitchen), `customer-e2e@chickentime.local` (customer, 1,450 pts, 1 order).
- [docs] Pre-launch setup: set `NEXT_PUBLIC_SITE_URL`, enter real Reigate NAP + FAQs in `/admin/marketing`, and test local Stripe webhooks via `stripe listen --forward-to localhost:3000/api/webhook`.

## Done
- [code] **Resilient Stripe confirmation (`0c8c8665`).** A paid order no longer depends on `checkout.session.completed` arriving. `success_url` now carries `?session_id={CHECKOUT_SESSION_ID}`; `/track/[id]` posts it to `POST /api/checkout/confirm`, which re-reads the session from Stripe and applies the same transition the webhook uses via one shared `applyPaidTransition()`. Idempotent through the existing `.eq('status', 'pending')` guard, so webhook + redirect can both fire without double-processing or double-capturing. Pure rules live in `lib/checkout/confirmation.ts` (session ownership, replay, authorisation); keyless local dev (no `STRIPE_SECRET_KEY`) auto-accepts so a local demo reaches the kitchen, and a configured test key always verifies the real session.
- [code] **Self-hosted fonts (`820b43b1`).** `next/font/google` is gone from the whole app: Geist via `geist` (same `--font-geist-*` variables), Inter via `@fontsource-variable/inter` (`--font-inter` declared on `<html>`), Oswald via `@fontsource-variable/oswald` at all three call sites (`/`, `/about`, contact client). `globals.css` tokens (`font-heading`, `font-sans`) unchanged. Verified: `next build` from a cleared `.next` emits **zero font warnings**, 14 woff2 bundled, 0 `fonts.googleapis.com` URLs in output.
- [code] **Dashboard "To accept" aligned with Kitchen Display (`c29af612`).** `lib/admin/pipeline.ts` (`countPipeline`, 4 unit tests) counts `pending_approval`, not unpaid `pending`; `/api/admin/dashboard` and the dashboard tiles + banner read the shared function. Landed together with the in-flight dashboard rework those files were carrying (the counter fix could not be split out of it).
- [code] **`/api/checkout/confirm` result codes separated (`unreleased`).** Stripe being unconfigured or unreachable is `503 stripe_unavailable`; a session Stripe does not recognise, or one belonging to another order, is `404 session_not_found` / `409 session_mismatch`. `retrieveCheckoutSession` now returns a `RetrieveSessionResult` union (`ok` / `not_found` / `unconfigured`) and rethrows every other Stripe error, so an auth or network failure is never mistaken for a missing session. Covered by 21 tests in `lib/checkout/confirmation.test.ts`.
- [test] **Playwright: `kitchen-acceptance` + `track` against `npx next start`** (port 3210, `--workers=1`): **27 passed, 24 skipped, 0 failed**. `track.spec.ts` is 9/9 green at 375 / 768 / 1440. `kitchen-acceptance.spec.ts` self-skips without `E2E_ADMIN_EMAIL` / `E2E_ADMIN_PASSWORD` (staff login), so **Kitchen acceptance was not exercised in this run** — set those to the `kitchen-e2e@chickentime.local` credentials to cover it.
  - **`/api/checkout/confirm` and the real accept/reject routes now have E2E coverage** (`e2e/checkout-confirm.spec.ts`, `e2e/kitchen-routes.spec.ts`). They do not stub: they seed orders, mint real sandbox Stripe sessions and manual-capture holds, and assert the DB row plus Stripe's own intent state. **`paid` cannot be reached server-side** — Stripe only creates a session's PaymentIntent on submission, and the hosted card page is cross-origin iframes behind anti-bot, so no headless spec should drive it. The `paid` happy path therefore rests on the unit tests; the E2E proves 400 / 404 / 409, the unpaid-refusal, the one-shot redirect post, and real capture/release.
  - **Kitchen fixtures now have a known local password** (`scripts/set-e2e-passwords.mjs`, value `local-e2e-only`, set via the admin API). `kitchen-e2e@chickentime.local` holds `Kitchen`; the admin-marketing spec needs the **owner** account (`admin-e2e@chickentime.local`).
  - Harness note: `E2E_WEB_COMMAND=…` + `PLAYWRIGHT_BASE_URL` together made Playwright refuse connections (`ERR_CONNECTION_REFUSED`, 27 false failures). Running the spec against an already-started `next start` via `PLAYWRIGHT_BASE_URL` alone works.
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
- Font dependencies are now committed (`8a1b7050`), so the build resolves on a fresh clone. That commit also carries the working tree's earlier dependency WIP (Next `^16.4.6`, `nodemailer ^10.6.1`, the `test:e2e` script, a lockfile reindent).
- Still uncommitted on local `master` (local git + local Supabase `127.0.0.1:54321` only): the 34 June migration renames (`supabase/migrations/20260606000000_*` … `20260927000000_*`), `supabase/config.toml`, `next.config.ts` (local-Supabase image host / `dangerouslyAllowLocalIP` dev fix), `AGENTS.md`, `graphify-out/`, and in-flight storefront redesign work (`/allergens`, `/contact`, `/deals`, `/order`, `/terms`, `components/Deals`, `components/Menu`, `components/Footer`, `components/admin/admin-sidebar`, `app/admin/menu/upload`).
- Local Stripe webhooks do not fire without `stripe listen --forward-to localhost:3000/api/webhook`; `supabase/config.toml` has no stripe block. The `/api/checkout/confirm` backstop (above) now covers the local case without the listener.
- 222 pre-existing ESLint errors remain in untouched files (`npx eslint <touched files>` must exit 0). The one in `app/admin/staff/page.tsx` (`react-hooks/set-state-in-effect`) is fixed: the filter effect now fetches through an async callback with an `active` guard instead of calling `setState` synchronously.
- `NEXT_PUBLIC_SITE_URL` and Reigate NAP are still local placeholders.
- Local-only Playwright fixtures exist in the dev DB: `kitchen-e2e@chickentime.local` (staff, `Kitchen`) and `customer-e2e@chickentime.local` (1,450 pts, 1 order). Not part of any migration.