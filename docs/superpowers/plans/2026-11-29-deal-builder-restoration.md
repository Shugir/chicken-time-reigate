# Deal Builder Restoration — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans (native). Steps use checkbox syntax.

**Goal:** Re-wire the three extracted customer components into their routes and hand-style them to the approved crisp light theme, without losing any existing behaviour.

**Architecture:** The page files become thin server wrappers (metadata + JSON-LD + `<Suspense>`) around self-loading client components. Each client component keeps its logic verbatim and only its surface tokens change, edited by hand per file.

**Tech Stack:** Next.js 16 App Router, React 19, Tailwind v4, Supabase (local), Vitest, Playwright.

**Spec:** The user's message of 2026-11-29 (Phase 2 UX requirements, Phase 3 theme split, Phase 4 verification).

## Global Constraints

- No bulk regex or scripted multi-file rewrites. Every class change is an explicit edit against a read file.
- Light pages: `#FAFAFA` page, `#FFFFFF` cards, `border-zinc-200/80`, crimson `#E4002B` CTAs, gold `#FFC72C` loyalty only, `tabular-nums` on prices and hours.
- `/deals` stays dark: `#171515` page, `#060000` titles, flush `#800000` sticky headers, no hairline boxes around item lists.
- Untouched: `supabase/config.toml`, `AGENTS.md`, `next.config.ts`, `graphify-out/`, the 34 June migration renames, `/account`, `/checkout`, `/track`, `/kitchen`, `/admin/*`.
- Nothing committed; leave the tree for the user's browser review.

## Review Focus

- A deal id that does not exist or is inactive: the detail route must not 500, and `/api/deals/active` only returns active deals, so `dealView` can be undefined.
- `useSearchParams` under `/deals/[dealId]`: must sit inside `<Suspense>` or the production build fails prerendering.
- Slots with `image_url = NULL` server-side vs client-side data: both paths must collapse, not show an empty frame.
- A poster whose artwork is wider than 4:3: `object-contain` must letterbox, never crop text or bottles.
- The floating cart pill over a sticky mobile bar: two fixed elements must not collide.

---

### Task 1: Re-wire `/order` and `/contact` to their client components

**Files:**
- Modify: `app/order/page.tsx`, `app/contact/page.tsx`

**Interfaces:**
- Produces: pages that render `OrderPageClient` / `ContactPageClient` unchanged.

- [ ] **Step 1:** Replace both files with the versions committed at `a970b7fa` (`app/order/page.tsx`) and `a4b9c896` (`app/contact/page.tsx`) — read them with `git show`, write them explicitly, keeping `generateMetadata` and the `JsonLd` calls.
- [ ] **Step 2:** Run `npx tsc --noEmit`. Expected: 0.

### Task 2: Create the deal detail route

**Files:**
- Create: `app/deals/[dealId]/page.tsx`

**Interfaces:**
- Consumes: `DealDetailClient` (default export, no props, reads `useParams().dealId`).
- Produces: `generateMetadata({ params })` returning `pageMetadata({ path, title, description }, context)`.

- [ ] **Step 1:** Write a server component: `generateMetadata` uses `loadSeoContext()` + `pageMetadata` with a generic deal title; the page returns `<Suspense fallback={<DealDetailSkeleton />}>` wrapping `<DealDetailClient />`.
- [ ] **Step 2:** Add `export const dynamic = 'force-dynamic'`.
- [ ] **Step 3:** `npx tsc --noEmit` → 0; `npx next build` reaches prerender without a `useSearchParams` error.

### Task 3: Deal hero poster — no cropping

**Files:**
- Modify: `components/Deals/DealDetailClient.tsx:740-760` (hero frame)

- [ ] **Step 1:** Change the hero `<Image>` from `object-cover` to `object-contain`, and give the frame a dark backing (`bg-[#171515]`), rounded corners and a matched aspect ratio so letterboxing reads as a poster mount rather than a gap.
- [ ] **Step 2:** Screenshot a bucket deal at 1440 and 375; confirm the artwork's text and edge bottles are fully visible.

### Task 4: Hand-style `DealDetailClient` to the light theme

**Files:**
- Modify: `components/Deals/DealDetailClient.tsx`

**Interfaces:** none emitted; visual only.

- [ ] **Step 1:** Page shell → `#FAFAFA`; cards → `#FFFFFF` with `border-zinc-200/80`; body text `text-zinc-700`/`text-zinc-500`.
- [ ] **Step 2:** Sidebar (`receipt`) → white card, dark `#171515` header bar, table rows `tabular-nums`, crimson CTA, readable disabled state (`bg-zinc-200 text-zinc-500`).
- [ ] **Step 3:** Slot badges: completed → crimson on white text; incomplete → `bg-zinc-100 text-zinc-700`. No white-on-white.
- [ ] **Step 4:** Verify no stacked per-unit rows remain and `Customise` renders once per card.

### Task 5: Order page — centred filters, null images, cart pill

**Files:**
- Modify: `components/Menu/OrderPageClient.tsx`, `components/Cart/CartDrawer.tsx`

- [ ] **Step 1:** Filter bar: `justify-center` on desktop, `overflow-x-auto` scroll on narrow.
- [ ] **Step 2:** Category/tab/item images: render nothing when `image_url` is null rather than an empty box.
- [ ] **Step 3:** Cart pill anchored `fixed bottom-5 right-5`; verify it clears cards and sticky bars.
- [ ] **Step 4:** `CartDrawer` white, warm borders, `tabular-nums` totals, crimson checkout button.

### Task 6: Verification

- [ ] `npx tsc --noEmit` → 0
- [ ] `npx eslint <touched files>` → 0
- [ ] `npx vitest run` → 877+ passing, including `deal-slot-picker-logic.test.ts`
- [ ] `npx next build` → 0
- [ ] Playwright screenshots at 1440/768/375 for `/order`, `/deals`, and two deal detail ids; inspect: no overflow, no cropped poster, no white-on-white, no stacked rows, no pill overlap.
