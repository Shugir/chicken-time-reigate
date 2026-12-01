# In-deal visibility for Customer Options — Phase 1 audit

Rollback point (Step 0): `1e100a02d80497e2778722b8846f9664404fb858`

Scope: Admin Edit Item (`Customer options` 01–07), deal customiser filtering in
`DealDetailClient`, `/api/checkout` behaviour, tests. No storefront or ops screen is
restructured.

## 1. How the 7 Customer Options groups are stored

They are **not** a modifier-group table. Each group is one or more flat `menu_items`
columns, each holding a JSON array:

| # | group | column(s) |
|---|---|---|
| 01 | Item Customize | `spicy_levels` (priced array), `ingredients` (string[]), `extra_ingredients` (priced) |
| 02 | Drinks | `drinks_regular`, `drinks_large` |
| 03 | Sides | `sides` |
| 04 | Fries | `fries_regular`, `fries_large` |
| 05 | Dips | `dips` |
| 06 | Add-ons | `add_ons` |
| 07 | Other Extras | `other_extras` |

Defined once in `components/admin/menu-item-editor/MenuItemEditor.tsx` as `GROUPS`,
mirroring the store's order in `lib/customizer-layout.ts`.

**Save path:** `MenuItemEditor` → `PATCH/POST /api/admin/menu-items[/:id]` →
`validateMenuItemInput` (`lib/menu-item-input.ts`), which allow-lists keys in `ALLOWED`
and validates each one. Adding a field means adding it there.

**Existing per-group JSONB precedent:** `modifier_select_modes` and
`modifier_free_counts` are `jsonb` columns on `menu_items`, validated as objects with
known group keys (`modifier_free_counts jsonb not null default '{}'` + an
`is object` check constraint, migration `20260927000000`). `show_in_deals` follows the
same shape, so no existing row or query breaks.

**Duplicate Item** reuses the same editor via `?from=<id>`; the form is prefilled from
the loaded `source`, so once the flag is part of the form state and payload it carries
over automatically.

## 2. How `/deals/[dealId]` loads and validates options

`app/deals/[dealId]/page.tsx` → `DealDetailClient`, which fetches
`/api/deals/active` + `/api/menu-items`, maps rows with `dbToMenuItem`, then:

```
optionsLayouts = new Map(items.map(i => [i.id, customizerLayout(itemConfig(i))]))
hasOptions     = optionsLayouts.get(id).length > 0   // ← shows the Customise button
```

`/api/menu-items` selects an explicit column list, so any new column must be added there
to reach the client.

## 3. How `/api/checkout` validates options

`priceCartLines` (`lib/checkout-pricing.ts`) prices every line **from the database**:
the spicy level must be one the item offers, every submitted extra must resolve via
`findOption(row, e)`, and the submitted price must match the recomputed unit price. A
sold-out extra is rejected earlier in the route.

## Finding: there is no "required option group" concept

A repo-wide search for `is_required` / `required_group` / `requiredGroup` returns
nothing, and neither `ModifierConfig`, `customizerLayout`, the deal slot logic nor
`priceCartLines` has any required-group rule. Mandatory-ness in this codebase is the
**deal's own slot minimums** (`min_qty` per slot in `lib/deal-engine`), which is a
different mechanism and is untouched by this work.

So requirement 4.3 ("a group required on standalone must be skippable in deals") has
nothing to bypass today. What it *does* need is the inverse guarantee, which is
testable and real: a group hidden from deals must also be **ignored by checkout** for
deal rows, and an option from a hidden group must never be silently priced or printed.

## Design

- `show_in_deals jsonb not null default '{}'` on `menu_items` — `{ [groupKey]: boolean }`,
  only the groups the employee has touched.
- Smart default resolved in one pure helper, used by the deal page only:
  `01` component keys → on in deals; `02`–`07` → off. The admin shows the resolved
  value, so a switch never lies about what customers see.
- Standalone `/order` keeps `customizerLayout(itemConfig(i))` untouched: all populated
  groups render regardless of the flag.
