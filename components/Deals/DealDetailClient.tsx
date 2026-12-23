'use client'

import { Suspense, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import Image from 'next/image'
import { useParams, useRouter, useSearchParams } from 'next/navigation'
import { ArrowLeft, ChevronDown, Minus, Plus, RotateCcw, ShoppingBag, SlidersHorizontal, X } from 'lucide-react'
import toast from 'react-hot-toast'
import { EMPTY_SELECTION, type ModifierSelection } from '@/components/Menu/ModifierForm'
import { GroupHeader, ItemOptionSections } from '@/components/Menu/GroupedCustomizer'
import QtyStepper from '@/components/Menu/QtyStepper'
import { countedQty, isSelectionComplete, preselectQty, setItemQty, slotOptionCount, stepperState, unitNumbers, upgradesTotal } from '@/components/Deals/deal-slot-picker-logic'
import { canToggleSlot, defaultOpenSlots, slotExtrasLabel } from '@/components/Deals/receipt-slot-logic'
import { customizerLayout, groupSelectedCount, receiptLines } from '@/lib/customizer-layout'
import { filterOptionsForDeal } from '@/lib/deals/deal-customisation-filter'
import type { Deal } from '@/lib/deal-engine'
import { matchDeals } from '@/lib/deal-engine'
import { dealsForItem, dealView, lockedSlotIndex, slotItems, type DealView, type PageDeal } from '@/lib/deal-page'
import { dbToMenuItem, FALLBACK_IMG, itemConfig, lineUnitPrice, type DbMenuItem, type MenuItem } from '@/lib/menu-items'
import { formatExtra } from '@/lib/order-modifiers'
import { useCart as useCartState, queueCartLine, queueDealLine, loadCart, saveCart } from '@/lib/use-cart'
import { useOpenCartListener } from '@/lib/cart-events'
import { changeLineQty } from '@/lib/cart-lines'
import { getStoreSettings } from '@/lib/store-settings-client'
import { CartPill } from '@/components/Cart/CartPill'
import { CartDrawer } from '@/components/Cart/CartDrawer'
import { cartCount, cartTotal } from '@/components/Cart/totals'
import { unitsFromPicks } from '@/components/Cart/deal-lines'
import { isPrivateImageUrl } from '@/lib/image-url'
import type { CartEntry } from '@/components/Cart/types'
import { AFTER_ADD_DEAL_PATH } from '@/lib/post-order-nav'

/** One picked unit. Each tap adds its own entry so units can carry different options. */
interface PickUnit { uid: string; item_id: string; selection: ModifierSelection; notes: string }

const LOCKED_UID = 'locked'
const UNIT_NOTES_MAX = 200
const money = (n: number) => `£${n.toFixed(2)}`
const pad2 = (n: number) => String(n).padStart(2, '0')
// A tab switch changes the route, which remounts this page: set on arrow-key switches so the new
// page puts focus back on the selected tab
const REFOCUS_TAB_KEY = 'dealTabRefocus'

/** "Spicy: Hot · No Lettuce · Coke ×2 · “no onions”", or '' when nothing is chosen. */
function summarise(u: PickUnit): string {
  const s = u.selection
  const note = u.notes.trim()
  return [
    ...(s.spicy ? [`Spicy: ${s.spicy}`] : []),
    ...s.removals.map((r) => `No ${r}`),
    ...s.additions,
    ...s.extras.map(formatExtra),
    ...(note ? [`“${note}”`] : []),
  ].join(' · ')
}

function Skeleton() {
  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 animate-pulse" role="status" aria-busy="true" aria-label="Loading deal">
      <div className="h-5 w-32 bg-zinc-200 rounded mb-6" />
      <div className="grid lg:grid-cols-12 gap-8">
        <div className="lg:col-span-8 space-y-4">
          <div className="h-64 bg-zinc-200 rounded-3xl" />
          <div className="h-40 bg-zinc-200 rounded-2xl" />
        </div>
        <div className="lg:col-span-4 h-72 bg-zinc-200 rounded-2xl" />
      </div>
    </div>
  )
}

// useSearchParams needs a Suspense boundary (Next 16: a prerendered page bails out to the client up to it)
export default function DealDetailClient() {
  return (
    <Suspense fallback={<Skeleton />}>
      <DealPageContent />
    </Suspense>
  )
}

function DealPageContent() {
  const { dealId } = useParams<{ dealId: string }>()
  const params = useSearchParams()
  const itemId = params.get('item')
  const editKey = params.get('edit')
  const router = useRouter()
  const [data, setData] = useState<{ deals: PageDeal[]; live: Deal[]; items: MenuItem[] } | null>(null)

  useEffect(() => {
    let cancelled = false
    const json = (res: Response) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      return res.json()
    }
    Promise.all([fetch('/api/deals/active').then(json), fetch('/api/menu-items').then(json)])
      .then(([deals, rows]: [Deal[], DbMenuItem[]]) => {
        if (cancelled) return
        setData({ deals: deals.filter((d) => d.type === 'bundle' || d.type === 'bogo') as unknown as PageDeal[], live: deals, items: rows.map(dbToMenuItem) })
      })
      .catch((err) => {
        console.error('Failed to load deal:', err)
        if (cancelled) return
        toast.error('Couldn’t load that deal. Please try again.', { id: 'deal-load-failed' })
        router.replace('/order')
      })
    return () => { cancelled = true }
  }, [router])

  const found = data?.deals.find((d) => d.id === dealId)
  const deal = found ? dealView(found) : undefined
  const tapped = itemId ? data?.items.find((i) => i.id === itemId && i.is_available !== false) : undefined
  const containing = data && tapped ? dealsForItem(data.deals, tapped) : []
  const locked = deal && tapped && lockedSlotIndex(deal, tapped) >= 0 ? tapped : undefined
  // Unknown/inactive deal: back to the menu. Tapped item not in this deal: the first deal that has it.
  const redirect = !data
    ? null
    : !deal
      ? '/order'
      : tapped && !locked && containing.length > 0
        ? `/deals/${containing[0].id}?item=${tapped.id}`
        : null

  useEffect(() => {
    if (!redirect) return
    if (redirect === '/order') toast('That deal isn’t available right now.', { id: 'deal-unavailable' })
    router.replace(redirect)
  }, [redirect, router])

  const goBack = () => (window.history.length > 1 ? router.back() : router.push('/order'))

  if (!data || redirect || !deal) return <Skeleton />

  const tabs = locked && containing.length >= 2 ? containing : []
  const switchTo = (id: string) => {
    if (id !== deal.id) router.replace(`/deals/${id}?item=${locked!.id}`)
  }
  const onTabKey = (e: KeyboardEvent, i: number) => {
    const next = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[e.key]
    if (next === undefined) return
    e.preventDefault()
    const target = tabs[(next + tabs.length) % tabs.length]
    try {
      if (target.id !== deal.id) sessionStorage.setItem(REFOCUS_TAB_KEY, '1')
    } catch {
      // Storage blocked: the switch still works, focus just isn't restored
    }
    switchTo(target.id)
  }

  return (
    <div className="min-h-screen bg-[#FAFAFA]">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-6 pb-32 lg:pb-12">
        <button
          onClick={goBack}
          className="min-h-[44px] inline-flex items-center gap-2 font-medium text-zinc-500 hover:text-zinc-900 transition-colors mb-4"
        >
          <ArrowLeft size={16} /> Back to menu
        </button>

        {tabs.length > 0 && (
          <div role="tablist" aria-label="Choose your deal" className="flex flex-wrap gap-2 mb-5">
            {tabs.map((t, i) => {
              const selected = t.id === deal.id
              return (
                <button
                  key={t.id}
                  ref={(el) => {
                    if (!el || !selected) return
                    try {
                      if (sessionStorage.getItem(REFOCUS_TAB_KEY)) { sessionStorage.removeItem(REFOCUS_TAB_KEY); el.focus() }
                    } catch {
                      // Storage blocked: no focus restore
                    }
                  }}
                  role="tab"
                  id={`deal-tab-${t.id}`}
                  aria-selected={selected}
                  aria-controls="deal-panel"
                  tabIndex={selected ? 0 : -1}
                  onClick={() => switchTo(t.id)}
                  onKeyDown={(e) => onTabKey(e, i)}
                  className={`border min-h-[44px] rounded-xl px-4 font-bold transition-colors ${ selected ? 'bg-[#171515] text-white border-[#171515]' : 'bg-white text-zinc-700 border-zinc-200 hover:border-zinc-400' }`}
                >
                  {t.name}
                  {/* Bundles show their price; a BOGO's name already says the offer */}
                  {t.type === 'bundle' && <> · <span className="tabular-nums">{dealView(t).priceLabel}</span></>}
                </button>
              )
            })}
          </div>
        )}

        <div id="deal-panel" role={tabs.length > 0 ? 'tabpanel' : undefined} aria-labelledby={tabs.length > 0 ? `deal-tab-${deal.id}` : undefined}>
          {/* key: switching deal (or locked item) starts a fresh build */}
          <DealBuilder key={`${deal.id}:${locked?.id ?? ''}:${editKey ?? ''}`} deal={deal} live={data.live} items={data.items} locked={locked} editKey={editKey} />
        </div>
      </div>
    </div>
  )
}

function DealBuilder({ deal, live, items, locked, editKey }: { deal: DealView; live: Deal[]; items: MenuItem[]; locked?: MenuItem; editKey?: string | null }) {
  const router = useRouter()
  // Blocks a second Add tap while navigation is in flight (it would queue the lines twice)
  const adding = useRef(false)
  const nextUid = useRef(0)
  const groups = deal.config.groups
  const lockedIndex = locked ? lockedSlotIndex(deal, locked) : -1

  // Editing a deal already in the cart: start from its saved units instead of an empty build
  const editing = editKey ? (loadCart<CartEntry>(sessionStorage)[editKey]?.deal ?? null) : null

  const initialPicks = (): Record<number, PickUnit[]> => {
    if (locked) return { [lockedIndex]: [{ uid: LOCKED_UID, item_id: locked.id, selection: EMPTY_SELECTION, notes: '' }] }
    if (!editing) return {}
    const bySlot = new Map(groups.map((g, gi) => [g.label, gi]))
    const picks: Record<number, PickUnit[]> = {}
    editing.units.forEach((u, n) => {
      const gi = bySlot.get(u.slot)
      if (gi === undefined) return
      // Ids only need to be unique within this build; the uids are re-minted on Add anyway
      picks[gi] = [...(picks[gi] ?? []), {
        uid: `e${n}`,
        item_id: u.item_id,
        selection: {
          spicy: (u.selection.spicy_level ?? '') as ModifierSelection['spicy'],
          removals: u.selection.removals ?? [],
          additions: u.selection.additions ?? [],
          extras: u.selection.extras ?? [],
        },
        notes: u.selection.notes ?? '',
      }]
    })
    return picks
  }

  // The cart itself lives on /order; this page shows what's already in it
  const [cart, setCart] = useCartState<CartEntry>()
  const [cartOpen, setCartOpen] = useState(false)
  useOpenCartListener(() => setCartOpen(true))
  const [storeOpen, setStoreOpen] = useState(true)
  const count = cartCount(cart)
  const cartTotalValue = cartTotal(cart, items, live)

  useEffect(() => {
    getStoreSettings()
      .then((data) => { if (data) setStoreOpen(data.isCurrentlyOpen ?? data.is_open ?? true) })
      .catch(() => {})
  }, [])

  const itemsById = useMemo(() => new Map(items.map((i) => [i.id, i])), [items])
  const available = useMemo(() => items.filter((i) => i.is_available !== false), [items])
  // An item's optional groups *as offered inside a deal*: only the groups the employee
  // left switched on for deals, and only if they are actually configured. Empty means
  // the card has no Customise button to offer. Standalone /order is unaffected: it keeps
  // using the full layout.
  const optionsLayouts = useMemo(
    () => new Map(items.map((i) => [
      i.id,
      filterOptionsForDeal({ groups: customizerLayout(itemConfig(i)), showInDeals: i.show_in_deals ?? null }),
    ])),
    [items],
  )
  const hasOptions = (itemId: string) => (optionsLayouts.get(itemId)?.length ?? 0) > 0
  // How many of that item's units carry a real choice (heat, removals, extras, dips); notes are a
  // separate field and are not counted here
  const customisedCount = (itemId: string, units: PickUnit[]) =>
    units.filter((u) => u.item_id === itemId && optionsLayouts.get(itemId)?.some((g) => groupSelectedCount(g, u.selection))).length

  /**
   * Fills every slot that has only one item to choose from with that item at the slot's
   * minimum, so the customer does not tap through a slot they had no choice in. Slots with
   * a real choice, and slots that already hold picks (a saved build, the locked item), are
   * left alone. The preselected units still carry their full Customise row.
   */
  const withStandardSlots = (base: Record<number, PickUnit[]>): Record<number, PickUnit[]> => {
    const next = { ...base }
    groups.forEach((g, gi) => {
      if (locked && gi === lockedIndex) return
      if (next[gi]?.length) return
      // Only in-stock products are candidates: an unavailable one is never rendered, so it
      // can neither make a slot look like a free choice nor be auto-filled into one.
      const only = slotItems(deal, gi, available)
      const qty = preselectQty(slotOptionCount(only), g.min_qty, g.max_qty)
      if (qty === 0) return
      next[gi] = Array.from({ length: qty }, (_, k) => ({
        // Stable per slot and position, so a reset from the same deal reuses the same keys
        uid: `s${gi}_${k}`, item_id: only[0].id, selection: EMPTY_SELECTION, notes: '',
      }))
    })
    return next
  }

  // picks[groupIndex] is one entry per picked unit. Single-item slots start filled.
  const [picks, setPicks] = useState<Record<number, PickUnit[]>>(() => withStandardSlots(initialPicks()))
  // The receipt's slot rows. A filled slot starts collapsed so the Total and Add button stay in
  // view; a slot still waiting on a choice starts open so the gap is obvious. Seeded from the
  // same build the picks start from, so the two can never disagree.
  const [openSlots, setOpenSlots] = useState<Set<number>>(() => {
    const built = withStandardSlots(initialPicks())
    return defaultOpenSlots(groups.map((_, gi) => (built[gi] ?? []).length), groups.map((g) => g.min_qty))
  })
  const toggleSlot = (gi: number) => setOpenSlots((prev) => {
    const next = new Set(prev)
    if (!next.delete(gi)) next.add(gi)
    return next
  })
  // Every customizer starts closed; only the customer's Customise tap opens one
  const [expanded, setExpanded] = useState<string | null>(null)
  // The one open per-unit drawer, as "slot:item": its unit list sits under that slot's cards and
  // the picked unit's own options sit inside it. Only one drawer is open at a time.
  const [drawer, setDrawer] = useState<string | null>(null)
  // Remove a unit from the drawer, then open the one that took its place (or close if none is left)
  const removeUnit = (gi: number, uid: string, nextUid?: string) => {
    removePick(gi, uid)
    setExpanded(nextUid ?? null)
  }
  const [upgradeQty, setUpgradeQty] = useState<Record<string, number>>({})
  // Slots that are filled as standard: one item to choose from, and the customer's picks are
  // exactly that slot's standard fill (nothing removed, nothing swapped).
  const standardSlots = useMemo(() => {
    const set = new Set<number>()
    groups.forEach((g, gi) => {
      if (locked && gi === lockedIndex) return
      const only = slotItems(deal, gi, available)
      const qty = preselectQty(slotOptionCount(only), g.min_qty, g.max_qty)
      if (qty === 0) return
      const mine = picks[gi] ?? []
      if (mine.length === qty && mine.every((u) => u.item_id === only[0].id)) set.add(gi)
    })
    return set
  }, [picks, groups, available, deal, locked, lockedIndex])
  const upgradeItems = (deal.config.upgrades?.item_ids ?? [])
    .filter((id) => itemsById.get(id)?.is_available !== false)
    .map((id) => itemsById.get(id))
    .filter((i): i is MenuItem => i != null)

  // Locked slot first, then the others in their configured order
  const order = lockedIndex >= 0 ? [lockedIndex, ...groups.map((_, i) => i).filter((i) => i !== lockedIndex)] : groups.map((_, i) => i)
  // Every unit is qty 1
  const slotCount = (gi: number) => (picks[gi] ?? []).length
  function removePick(gi: number, uid: string) {
    setPicks((prev) => ({ ...prev, [gi]: (prev[gi] ?? []).filter((p) => p.uid !== uid) }))
    setExpanded((e) => (e === uid ? null : e))
  }
  function updatePick(gi: number, uid: string, patch: Partial<Pick<PickUnit, 'selection' | 'notes'>>) {
    setPicks((prev) => ({ ...prev, [gi]: (prev[gi] ?? []).map((p) => (p.uid === uid ? { ...p, ...patch } : p)) }))
  }

  // ── Deal math: the checkout engine's own discount ──
  const units = order.flatMap((gi) => (picks[gi] ?? []).map((u) => ({ gi, u })))
  const complete = isSelectionComplete(groups, Object.fromEntries(
    groups.map((_, gi) => [gi, (picks[gi] ?? []).map((u) => ({ item_id: u.item_id, qty: 1 }))]),
  ))
  const remaining = groups.reduce((n, g, gi) => n + Math.max(0, g.min_qty - slotCount(gi)), 0)
  const priceOf = (id: string) => itemsById.get(id)?.price ?? 0
  const itemsSum = units.reduce((s, { u }) => s + priceOf(u.item_id), 0)
  // matchDeals bundles only min_qty items per slot, so picks beyond min_qty stay full price
  const saving = complete
    ? matchDeals(
        units.map(({ u }) => ({ menu_item_id: u.item_id, quantity: 1 })),
        [deal.engine],
        new Map(available.map((i) => [i.id, { id: i.id, price: i.price, category: i.category, is_available: true }])),
      ).totalDiscount
    : 0
  const unitExtras = (u: PickUnit) => {
    const item = itemsById.get(u.item_id)
    return item ? lineUnitPrice(item, { spicy_level: u.selection.spicy ?? undefined, extras: u.selection.extras }) - item.price : 0
  }
  const extrasSum = units.reduce((s, { u }) => s + unitExtras(u), 0)
  const chosenUpgrades = upgradeItems.filter((i) => (upgradeQty[i.id] ?? 0) > 0)
  const upgradesSum = upgradesTotal(chosenUpgrades.map((i) => ({ price: i.price, qty: upgradeQty[i.id] })))
  const total = itemsSum - saving + extrasSum + upgradesSum

  const handleAdd = () => {
    if (!complete || adding.current) return
    adding.current = true
    try {
      // Editing replaces the saved deal rather than adding a second copy of it
      if (editKey) {
        const current = loadCart<CartEntry>(sessionStorage)
        if (current[editKey]) {
          delete current[editKey]
          saveCart(sessionStorage, current)
        }
      }
      // One cart line for the whole deal: the customer edits the deal, not its units. Checkout
      // expands it to these units, so matchDeals still charges the bundle price.
      queueDealLine(sessionStorage, {
        id: deal.id,
        name: deal.name,
        // Upgrades are queued as lines of their own below, so they are not in the box's price.
        price: total - upgradesSum,
        imageUrl: deal.imageUrl,
        units: unitsFromPicks(groups, Object.fromEntries(
          order.map((gi) => [gi, (picks[gi] ?? []).map((u) => ({
            item_id: u.item_id,
            selection: { spicy_level: u.selection.spicy ?? undefined, removals: u.selection.removals, additions: u.selection.additions, extras: u.selection.extras, notes: u.notes.trim() || undefined },
          }))]),
        )),
      })
      // Upgrades are ordinary menu items at their normal price
      for (const i of chosenUpgrades) queueCartLine(sessionStorage, i.id, { removals: [], additions: [], extras: [] }, upgradeQty[i.id])
    } catch {
      // sessionStorage itself throws when site data is blocked: the lines can't be queued
    }
    // Back to the deals list (its cart shell picks up the queued line); replace, so
    // browser Back from /deals doesn't reopen this page
    router.replace(AFTER_ADD_DEAL_PATH)
  }

  const handleReset = () => {
    // Back to a fresh build: customisations cleared, real choices cleared, single-item slots
    // restored to their standard fill, receipt rows back to their default fold.
    const fresh = withStandardSlots(initialPicks())
    setPicks(fresh)
    setOpenSlots(defaultOpenSlots(groups.map((_, gi) => (fresh[gi] ?? []).length), groups.map((g) => g.min_qty)))
    setExpanded(null)
    setDrawer(null)
    setUpgradeQty({})
  }

  const heroItem = locked ?? (groups.length > 0 ? slotItems(deal, 0, available)[0] : undefined)
  // The deal's own artwork, else a slot item's photo so the hero is never blank
  const heroImage = deal.imageUrl || heroItem?.image || FALLBACK_IMG
  // What the deal contains, as "01. Chicken Piece x 4" lines
  const itemLines = order.map((gi, pos) => {
    const g = groups[gi]
    const same = slotItems(deal, gi, available, locked)
    const name = same.length === 1 ? same[0].name : g.label
    return `${pad2(pos + 1)}. ${name} x ${g.min_qty}`
  })
  // The tapped item's add-ons and its note get their own "Optional" group after the deal's
  // slots; its own options (01 Item Customize) stay under it. Only groups visible in deals
  // appear here: a group switched off for deals must not reappear as "Optional".
  const lockedUnit = lockedIndex >= 0 ? (picks[lockedIndex] ?? []).find((u) => u.uid === LOCKED_UID) : undefined
  // Which groups appear comes from `optionsLayouts` (already filtered for deals);
  // `lockedConfig` only supplies the option data those sections read.
  const lockedConfig = locked ? itemConfig(locked) : null
  const optionalLayout = locked ? (optionsLayouts.get(locked.id) ?? []).filter((g) => g.key !== 'item') : []
  const showOptional = Boolean(locked && lockedUnit)
  const optionalNumber = pad2(order.length + 1)
  const upgradesNumber = pad2(order.length + (showOptional ? 2 : 1))
  const receiptNumber = pad2(order.length + (showOptional ? 1 : 0) + (upgradeItems.length > 0 ? 2 : 1))
  const ctaLabel = complete ? 'Add +' : `Select required items (${remaining} left)`
  // The selection count shows what the customer still has to choose; standard slots are already done
  const chosenCount = countedQty(
    Object.fromEntries(groups.map((_, gi) => [gi, (picks[gi] ?? []).map((u) => ({ item_id: u.item_id, qty: 1 }))])),
    groups,
    standardSlots,
  )
  const choiceTotal = groups.reduce((n, g, gi) => (standardSlots.has(gi) ? n : n + Math.max(1, g.min_qty)), 0)

  // One unit's own options and note, shown inside the drawer once that unit is opened
  const unitOptions = (gi: number, unit: PickUnit) => {
    const item = itemsById.get(unit.item_id)
    if (!item) return null
    const isLocked = unit.uid === LOCKED_UID
    // The tapped item shows only its own options here; the rest are in the Optional group
    const panelLayout = isLocked ? (optionsLayouts.get(item.id) ?? []).filter((g) => g.key === 'item') : optionsLayouts.get(item.id) ?? []
    // Matches the row's aria-controls ("unit-panel-<uid>"), so the button points at this panel
    const panelId = `unit-panel-${unit.uid}`
    return (
      <div id={panelId} className="border rounded-xl border-zinc-200 bg-zinc-50 p-3 sm:p-4 space-y-4">
        <ItemOptionSections
          layout={panelLayout}
          config={itemConfig(item)}
          value={unit.selection}
          onChange={(next) => updatePick(gi, unit.uid, { selection: next })}
          soldOut={item.sold_out_extras}
        />
        {!isLocked && (
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="font-semibold text-zinc-700" htmlFor={`note-${unit.uid}`}>Special instructions</label>
              <span className="text-zinc-500 tabular-nums">{unit.notes.length} / {UNIT_NOTES_MAX}</span>
            </div>
            <input
              id={`note-${unit.uid}`}
              type="text"
              value={unit.notes}
              onChange={(e) => updatePick(gi, unit.uid, { notes: e.target.value })}
              placeholder="No onions"
              maxLength={UNIT_NOTES_MAX}
              className="border w-full border-zinc-200 rounded-xl px-3 py-2.5 min-h-[44px] sm:text-sm text-zinc-900 placeholder-zinc-400 bg-white focus:outline-none focus:border-brand-red"
            />
          </div>
        )}
      </div>
    )
  }

  /** One slot's picked units of `itemId`, numbered #1…#n, with the open unit's options beneath it. */
  const unitDrawer = (gi: number, itemId: string, itemName: string) => {
    const slotPicks = picks[gi] ?? []
    const numbers = unitNumbers(slotPicks)
    // Numbered across the whole slot, so the numbers match the badge and the receipt
    const entries = slotPicks.flatMap((unit, i) => (unit.item_id === itemId ? [{ unit, n: numbers[i] }] : []))
    const panelId = `drawer-${gi}-${itemId}`
    const headingId = `${panelId}-title`
    return (
      <div
        id={panelId}
        role="region"
        aria-labelledby={headingId}
        onKeyDown={(e: KeyboardEvent<HTMLDivElement>) => {
          // A panel opened over the cards is closed with Escape, back to the Customise button
          if (e.key === 'Escape') { setDrawer(null); setExpanded(null) }
        }}
        className="border rounded-2xl border-brand-red/25 bg-white p-3 sm:p-4 space-y-3"
      >
        <div className="flex items-center justify-between gap-3">
          <h4 id={headingId} className="font-bold text-zinc-900">
            Customise {itemName}
            <span className="ml-1.5 font-normal text-zinc-500 tabular-nums">({entries.length} {entries.length === 1 ? 'unit' : 'units'})</span>
          </h4>
          <button
            type="button"
            onClick={() => { setDrawer(null); setExpanded(null) }}
            aria-label={`Close ${itemName} customisation`}
            className="w-9 h-9 shrink-0 rounded-full flex items-center justify-center text-zinc-500 hover:text-brand-red hover:bg-zinc-100 transition-colors"
          >
            <X size={16} />
          </button>
        </div>
        <ul className="space-y-2">
          {entries.map(({ unit, n }) => {
            const summary = summarise(unit)
            const open = expanded === unit.uid
            const isLocked = unit.uid === LOCKED_UID
            const canOpen = !isLocked || (optionsLayouts.get(itemId) ?? []).some((g) => g.key === 'item')
            // An item with no optional groups has nothing to open, so its row is a plain label
            const rowId = canOpen ? `unit-panel-${unit.uid}` : undefined
            return (
              <li key={unit.uid} className="border rounded-xl border-zinc-200 overflow-hidden bg-white">
                <div className="flex items-center gap-2 px-3 py-2">
                  <button
                    type="button"
                    onClick={() => canOpen && setExpanded(open ? null : unit.uid)}
                    {...(canOpen ? { 'aria-expanded': open, 'aria-controls': rowId } : {})}
                    disabled={!canOpen}
                    className="min-w-0 flex-1 min-h-[44px] flex items-center gap-2 text-left disabled:cursor-default"
                  >
                    <span className="shrink-0 rounded-md bg-zinc-100 px-1.5 py-1 font-bold text-zinc-600 tabular-nums">#{n}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold text-zinc-900 truncate">{itemName}</span>
                      {summary && <span className="block text-zinc-500 truncate">{summary}</span>}
                    </span>
                    {canOpen && <ChevronDown size={14} aria-hidden="true" className={`shrink-0 text-zinc-400 transition-transform ${open ? 'rotate-180' : ''}`} />}
                  </button>
                  {isLocked ? (
                    <span className="shrink-0 rounded-md bg-brand-red/10 text-[11px] font-bold uppercase px-2 py-1">Your choice</span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        // Removing the open unit opens the one that slides into its place, so the
                        // customer stays in the list rather than being dropped back to the cards.
                        const next = entries.find((e) => e.unit.uid !== unit.uid)
                        removeUnit(gi, unit.uid, next && open ? next.unit.uid : undefined)
                      }}
                      aria-label={`Remove ${itemName} #${n}`}
                      className="w-11 h-11 shrink-0 rounded-full flex items-center justify-center text-zinc-500 hover:text-brand-red hover:bg-zinc-100 transition-colors"
                    >
                      <X size={15} />
                    </button>
                  )}
                </div>
                {open && canOpen && unitOptions(gi, unit)}
              </li>
            )
          })}
        </ul>
      </div>
    )
  }

  const receipt = (showActions: boolean) => (
    <aside aria-label="Your selection" className="bg-white rounded-2xl border border-zinc-200/80 shadow-sm">
      <div className="flex items-center justify-between gap-3 bg-[#171515] rounded-t-2xl px-4 py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span aria-hidden="true" className="w-6 h-6 shrink-0 rounded-full bg-brand-red text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
            {receiptNumber}
          </span>
          <div className="min-w-0">
            <h2 className="text-xs font-semibold text-white">Your Selection</h2>
            <p className="text-[11px] leading-tight text-white/60 truncate">{deal.name}</p>
          </div>
        </div>
        <div className="text-right shrink-0">
          <p className="text-[10px] font-medium uppercase tracking-wider text-white/50">Live total</p>
          <p className="text-base font-bold text-white tabular-nums">{money(total)}</p>
        </div>
      </div>

      <div className="p-4 space-y-3">
        <div className="space-y-2.5">
          {units.length === 0 && chosenUpgrades.length === 0 ? (
            <p className="text-xs text-zinc-500">Nothing picked yet.</p>
          ) : (
            <>
              {/* One block per slot, in the page's order, so the receipt reads like the deal */}
              {/* Every slot header shows, so a still-empty category is visible as a gap to fill */}
              {order.map((gi, pos) => {
                const groupUnits = (picks[gi] ?? []).map((u) => ({ u, item: itemsById.get(u.item_id) }))
                  .filter((x): x is { u: PickUnit; item: MenuItem } => x.item != null)
                const met = groupUnits.length >= groups[gi].min_qty
                // A filled slot folds its units away by default; an empty one stays open with the
                // hint that says what to do, so an unfilled category is never a blank row.
                const togglable = canToggleSlot(groupUnits.length)
                const open = togglable && openSlots.has(gi)
                // Customised rows still show their summary while folded, so nothing is hidden behind the chevron
                const summaryLines = groupUnits.map(({ u }) => summarise(u)).filter(Boolean)
                // Paid extras stay visible on the folded row rather than only in the total
                const extrasBadge = slotExtrasLabel(groupUnits.map(({ u }) => unitExtras(u)))
                const listId = `receipt-slot-${gi}`
                const heading = (
                  <>
                    <span className="min-w-0 truncate text-[11px] font-bold uppercase leading-tight tracking-wide text-brand-red tabular-nums">
                      {pad2(pos + 1)}. {groups[gi].label}
                    </span>
                    <span className="ml-auto flex shrink-0 items-center gap-1.5">
                      {extrasBadge && (
                        <span className="whitespace-nowrap rounded-full bg-zinc-100 px-2 py-0.5 text-[11px] font-medium text-zinc-600 tabular-nums">{extrasBadge}</span>
                      )}
                      <span className={`whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-medium tabular-nums ${ met ? 'bg-emerald-50 text-emerald-700' : 'bg-zinc-100 text-zinc-600' }`}>
                        {groupUnits.length} of {groups[gi].max_qty} selected
                      </span>
                    </span>
                  </>
                )
                return (
                  <section key={gi} aria-label={groups[gi].label}>
                    {togglable ? (
                      <button
                        type="button"
                        onClick={() => toggleSlot(gi)}
                        aria-expanded={open}
                        aria-controls={listId}
                        className="flex w-full min-h-[32px] items-center gap-2 text-left rounded-lg -mx-1 px-1 hover:bg-zinc-50 transition-colors"
                      >
                        {heading}
                        <ChevronDown size={14} aria-hidden="true" className={`w-3.5 h-3.5 shrink-0 text-zinc-400 transition-transform ${open ? 'rotate-180' : ''}`} />
                      </button>
                    ) : (
                      <div className="flex min-h-[32px] items-center gap-2">{heading}</div>
                    )}
                    {open && summaryLines.length > 0 && (
                      <p className="mt-0.5 text-[11px] text-zinc-500">{summaryLines.join(' · ')}</p>
                    )}
                    <ul id={listId} hidden={togglable && !open} className="mt-1.5 space-y-1 pl-3">
                      {groupUnits.length === 0 ? (
                        <li className="text-[11px] italic text-zinc-400">Choose {groups[gi].min_qty} to unlock the deal price</li>
                      ) : groupUnits.map(({ u, item }) => {
                        const extras = receiptLines(customizerLayout(itemConfig(item)), itemConfig(item), u.selection, '')
                          .filter((l) => typeof l.amount === 'number')
                        return (
                          <li key={u.uid} className="text-xs">
                            <div className="flex items-center justify-between gap-3">
                              <span className="min-w-0 flex-1 truncate text-zinc-700">{item.name}</span>
                              <span className="shrink-0 tabular-nums text-zinc-700">{money(item.price)}</span>
                              {/* The locked item is removed from its slot card; these rows remove themselves */}
                              {u.uid !== LOCKED_UID && (
                                <button
                                  type="button"
                                  onClick={() => removePick(gi, u.uid)}
                                  aria-label={`Remove ${item.name}`}
                                  className="shrink-0 -my-1 w-7 h-7 rounded-full flex items-center justify-center text-zinc-400 hover:text-brand-red hover:bg-zinc-100 transition-colors"
                                >
                                  <X size={13} />
                                </button>
                              )}
                            </div>
                            {extras.map((l, i) => (
                              <div key={i} className="flex items-baseline gap-3 pl-3 text-[11px] text-zinc-500">
                                <span className="min-w-0 flex-1">{l.label}</span>
                                <span className="shrink-0 tabular-nums">
                                  {(l.amount as number) < 0 ? `−${money(-(l.amount as number))}` : `+${money(l.amount as number)}`}
                                </span>
                              </div>
                            ))}
                          </li>
                        )
                      })}
                    </ul>
                  </section>
                )
              })}
              {chosenUpgrades.length > 0 && (
                <section aria-label="Upgrades">
                  <h3 className="text-[11px] font-bold uppercase leading-tight tracking-wide text-brand-red">Upgrades</h3>
                  <ul className="mt-1.5 space-y-1 pl-3">
                    {chosenUpgrades.map((i) => (
                      <li key={i.id} className="flex items-center justify-between gap-3 text-xs">
                        <span className="min-w-0 flex-1 truncate text-zinc-700">{i.name} × {upgradeQty[i.id]}</span>
                        <span className="shrink-0 tabular-nums text-zinc-700">+{money(i.price * upgradeQty[i.id])}</span>
                        <button
                          type="button"
                          onClick={() => setUpgradeQty((prev) => ({ ...prev, [i.id]: 0 }))}
                          aria-label={`Remove ${i.name}`}
                          className="shrink-0 -my-1 w-7 h-7 rounded-full flex items-center justify-center text-zinc-400 hover:text-brand-red hover:bg-zinc-100 transition-colors"
                        >
                          <X size={13} />
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </>
          )}
        </div>

        <div className="space-y-1.5 border-t border-zinc-100 pt-3">
          <div className="flex items-center justify-between text-xs">
            <span className="text-zinc-500">Items at menu price</span>
            <span className="tabular-nums text-zinc-700">{money(itemsSum)}</span>
          </div>
          <div className="flex items-center justify-between text-xs">
            <span className="text-zinc-500">Deal saving</span>
            <span className="tabular-nums text-emerald-700">−{money(saving)}</span>
          </div>
          <div className="flex items-center justify-between text-xs">
            <span className="text-zinc-500">Extras &amp; upgrades</span>
            <span className="tabular-nums text-zinc-700">+{money(extrasSum + upgradesSum)}</span>
          </div>
          <div className="flex items-center justify-between border-t border-zinc-100 pt-2 text-sm font-bold text-zinc-900">
            <span>Total</span>
            <span className="tabular-nums">{money(total)}</span>
          </div>
        </div>

        <div className="space-y-2 pt-1">
          {showActions && (
            <button
              type="button"
              onClick={handleAdd}
              disabled={!complete}
              aria-label={complete ? `Add ${deal.name} to order, ${money(total)}` : undefined}
              className="w-full flex items-center justify-between gap-2 rounded-xl bg-brand-red px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-red-700 disabled:cursor-not-allowed disabled:bg-zinc-200 disabled:text-zinc-500"
            >
              <span className="truncate text-left">{complete ? ctaLabel : `Choose your items (${chosenCount} of ${choiceTotal} selected)`}</span>
              {complete && <span className="shrink-0 text-sm font-bold tabular-nums">{money(total)}</span>}
            </button>
          )}
          <button
            type="button"
            onClick={handleReset}
            className="w-full min-h-[36px] flex items-center justify-center gap-2 text-xs font-semibold text-zinc-500 hover:text-zinc-700 transition-colors"
          >
            <RotateCcw size={14} aria-hidden="true" />
            <span>Reset all</span>
          </button>
        </div>
      </div>
    </aside>
  )

  return (
    <>
      <div className="grid lg:grid-cols-12 gap-8 items-start">
        {/* Left: hero + numbered groups */}
        <div className="lg:col-span-8 space-y-6 min-w-0">
          <header className="grid sm:grid-cols-2 gap-5 items-center">
            <div className="relative aspect-[1376/768] rounded-3xl overflow-hidden bg-[#171515] ring-1 ring-inset ring-white/10">
              {/* The deal artwork already carries its own name and price, so it is shown whole
                  (object-contain) on a matching dark mount: cropping would cut off the text and
                  the bottles at the edges. Local storage URLs skip the optimiser, which rejects
                  private IPs. */}
              {isPrivateImageUrl(heroImage) ? (
                // eslint-disable-next-line @next/next/no-img-element -- local storage URLs are rejected by the optimiser (400), so a plain img is the only working path
                <img src={heroImage} alt={deal.imageUrl ? deal.name : heroItem?.name ?? deal.name} className="absolute inset-0 h-full w-full object-contain" />
              ) : (
                <Image src={heroImage} alt={deal.imageUrl ? deal.name : heroItem?.name ?? deal.name} fill priority sizes="(max-width: 640px) 100vw, 400px" className="object-contain" />
              )}
              {/* Seated on the artwork's own edge rather than overlapping it: these deal images already
                  carry the deal name and price in the top-right corner, which a corner badge covered up. */}
              <div className="absolute bottom-3 right-3 bg-brand-red text-[11px] font-black px-3 py-1.5 rounded-xl shadow-lg text-white">{deal.badge}</div>
            </div>
            <div>
              <h1 className="font-heading font-black text-zinc-900 leading-tight">{deal.name}</h1>
              <ol className="mt-3 space-y-0.5 text-zinc-700 tabular-nums">
                {itemLines.map((line) => <li key={line}>{line}</li>)}
              </ol>
              {deal.headline && <p className="mt-3 font-heading font-black text-brand-red tabular-nums">{deal.headline}</p>}
              <p className="text-zinc-500 mt-2 leading-relaxed">Choose your items below</p>
            </div>
          </header>

          {order.map((gi, pos) => {
            const group = groups[gi]
            const count = slotCount(gi)
            const chosen = picks[gi] ?? []
            const titleId = `slot-${gi}`
            const need = group.min_qty === group.max_qty ? `${group.min_qty}` : `${group.min_qty}-${group.max_qty}`
            // Filled as standard: nothing to choose here, so it never asks the customer to select
            const isStandard = standardSlots.has(gi)
            return (
              <section key={gi} aria-labelledby={titleId} className="bg-white rounded-2xl border border-zinc-200/80">
                <GroupHeader
                  number={pad2(pos + 1)}
                  title={group.label}
                  subtitle={gi === lockedIndex ? 'Your choice. Set its options below.' : isStandard ? 'Included as standard. Customise it below if you like.' : `${count} of ${need} selected`}
                  titleId={titleId}
                  light
                  right={
                    // What the slot asks for and what it costs, so the customer sees what the deal covers
                    <span className={`ml-auto rounded-full px-2.5 py-1 font-bold ${ isStandard || count >= group.min_qty ? 'bg-brand-red text-white' : 'bg-zinc-100 text-zinc-700' }`}>
                      {isStandard
                        ? `Included as standard · ${group.note}`
                        : count >= group.min_qty ? `${count} Selected · ${group.note}` : `Select ${need} ${need === '1' ? 'item' : 'items'} · ${group.note}`}
                    </span>
                  }
                />
                <div className="p-3 sm:p-5 space-y-4">
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
                    {slotItems(deal, gi, available, locked).map((item) => {
                      const qty = chosen.filter((p) => p.item_id === item.id).length
                      const step = stepperState(count, group.min_qty, group.max_qty)
                      const customised = customisedCount(item.id, chosen)
                      const customisable = hasOptions(item.id)
                      const drawerKey = `${gi}:${item.id}`
                      const drawerOpen = drawer === drawerKey
                      const drawerId = `drawer-${gi}-${item.id}`
                      // The picture is decoration only: it never adds anything, so a tap on it is
                      // not mistaken for a pick. Every change goes through the controls below it.
                      return (
                        <div
                          key={item.id}
                          className={`relative min-w-0 rounded-xl border-2 overflow-hidden ${ qty > 0 ? 'border-brand-red' : 'border-zinc-200 bg-white' }`}
                        >
                          <div className="relative w-full aspect-[4/3] bg-zinc-50">
                            {isPrivateImageUrl(item.image) ? (
                              // eslint-disable-next-line @next/next/no-img-element -- see the hero comment
                              <img src={item.image || undefined} alt="" className="absolute inset-0 h-full w-full object-cover" />
                            ) : (
                              <Image src={item.image} alt="" fill className="object-cover" sizes="200px" />
                            )}
                            {qty > 0 && (
                              <span className="absolute top-1.5 right-1.5 min-w-[22px] h-[22px] px-1.5 rounded-full bg-brand-red text-[11px] font-bold flex items-center justify-center tabular-nums">
                                {qty}
                              </span>
                            )}
                          </div>
                          <div className="p-2 sm:p-2.5 space-y-2">
                            <p className={`text-xs sm:text-sm font-semibold leading-tight break-words ${qty > 0 ? 'text-brand-red' : 'text-zinc-900'}`}>
                              {item.name}
                            </p>
                            {isStandard ? (
                              // Filled by the deal itself: a fixed quantity, shown rather than offered,
                              // so the standard fill cannot be broken by a stray tap
                              <span className="inline-flex items-center gap-1 rounded-md bg-zinc-100 px-2 py-1 font-bold text-zinc-700 tabular-nums">
                                Qty: {Math.max(1, group.min_qty)} · Standard
                              </span>
                            ) : (
                              <div className="rounded-lg bg-zinc-50 p-0.5 flex items-center justify-between gap-1">
                                <button
                                  type="button"
                                  onClick={() => setPicks((prev) => ({ ...prev, [gi]: setItemQty(prev[gi] ?? [], item.id, qty - 1, () => ({
                                    uid: `u${nextUid.current++}`, item_id: item.id, selection: EMPTY_SELECTION, notes: '',
                                  })) }))}
                                  disabled={!step.canDecrement}
                                  aria-label={`Remove one ${item.name}`}
                                  className="w-9 h-9 rounded-md bg-white border border-zinc-200 flex items-center justify-center text-zinc-700 hover:border-zinc-400 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                                >
                                  <Minus size={14} />
                                </button>
                                <span className="min-w-0 font-bold text-zinc-900 tabular-nums" aria-live="polite">
                                  {qty}
                                  {step.hint && <span className="block font-semibold uppercase text-zinc-500">{step.hint}</span>}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => setPicks((prev) => ({ ...prev, [gi]: setItemQty(prev[gi] ?? [], item.id, qty + 1, () => ({
                                    uid: `u${nextUid.current++}`, item_id: item.id, selection: EMPTY_SELECTION, notes: '',
                                  })) }))}
                                  disabled={!step.canIncrement}
                                  aria-label={`Add one ${item.name}`}
                                  className="w-9 h-9 rounded-md bg-zinc-900 text-white flex items-center justify-center hover:bg-zinc-700 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                                >
                                  <Plus size={14} />
                                </button>
                              </div>
                            )}
                            {customisable && qty > 0 && (
                              <button
                                type="button"
                                onClick={() => {
                                  // Switch cleanly to this item: any unit open under another item closes
                                  if (drawerOpen) { setDrawer(null); setExpanded(null) } else { setDrawer(drawerKey); setExpanded(null) }
                                }}
                                aria-expanded={drawerOpen}
                                aria-controls={drawerId}
                                className={`w-full min-h-[36px] rounded-lg border flex items-center justify-center gap-1.5 sm:text-xs font-bold transition-colors ${ drawerOpen ? 'border-brand-red bg-brand-red text-white' : 'border-zinc-200 text-brand-red hover:border-brand-red hover:bg-brand-red/5' }`}
                              >
                                <SlidersHorizontal size={13} aria-hidden="true" />
                                <span>Customise</span>
                                {customised > 0 && (
                                  <span className={`rounded-full px-1.5 tabular-nums ${ drawerOpen ? 'bg-white text-brand-red' : 'bg-brand-red text-white' }`}>
                                    {customised}
                                  </span>
                                )}
                              </button>
                            )}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                  {/* The unit list opens under the cards, only for the item whose Customise was tapped */}
                  {chosen.length > 0 && (() => {
                    const [openGi, openItemId] = (drawer ?? '').split(':')
                    if (openGi !== String(gi) || !openItemId) return null
                    return unitDrawer(gi, openItemId, itemsById.get(openItemId)?.name ?? group.label)
                  })()}
                </div>
              </section>
            )
          })}

          {showOptional && locked && lockedUnit && lockedConfig && (
            <section aria-labelledby="deal-optional" className="bg-white rounded-2xl border border-zinc-200/80">
              <GroupHeader
                number={optionalNumber}
                title="Optional"
                subtitle={`Extras for your ${locked.name}, at their listed price`}
                titleId="deal-optional"
                light
              />
              <div className="p-3 sm:p-5 space-y-4">
                {optionalLayout.length > 0 && (
                  <ItemOptionSections
                    layout={optionalLayout}
                    config={lockedConfig}
                    value={lockedUnit.selection}
                    onChange={(next) => updatePick(lockedIndex, LOCKED_UID, { selection: next })}
                    soldOut={locked.sold_out_extras}
                  />
                )}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="font-semibold text-zinc-700" htmlFor="note-locked-optional">Special instructions</label>
                    <span className="text-zinc-500 tabular-nums">{lockedUnit.notes.length} / {UNIT_NOTES_MAX}</span>
                  </div>
                  <input
                    id="note-locked-optional"
                    type="text"
                    value={lockedUnit.notes}
                    onChange={(e) => updatePick(lockedIndex, LOCKED_UID, { notes: e.target.value })}
                    placeholder="No onions"
                    maxLength={UNIT_NOTES_MAX}
                    className="border w-full border-zinc-200 rounded-xl px-3 py-2.5 min-h-[44px] sm:text-sm text-zinc-900 placeholder-zinc-400 bg-white focus:outline-none focus:border-brand-red"
                  />
                </div>
              </div>
            </section>
          )}

          {upgradeItems.length > 0 && (
            <section aria-labelledby="deal-upgrades" className="bg-white rounded-2xl border border-zinc-200/80">
              <GroupHeader
                number={upgradesNumber}
                title={deal.config.upgrades?.label || 'Upgrade your deal'}
                subtitle="Added at the normal menu price"
                titleId="deal-upgrades"
                light
                right={chosenUpgrades.length > 0 && (
                  <span className="shrink-0 rounded-full px-2.5 py-1 bg-brand-red text-xs font-bold">
                    {chosenUpgrades.reduce((n, i) => n + upgradeQty[i.id], 0)} Selected
                  </span>
                )}
              />
              <div className="p-3 sm:p-5 divide-zinc-100">
                {upgradeItems.map((item) => (
                  <div key={item.id} className="flex items-center gap-3 py-2">
                    <div className="relative w-12 h-12 shrink-0 rounded-lg overflow-hidden bg-zinc-50">
                      {isPrivateImageUrl(item.image) ? (
                        // eslint-disable-next-line @next/next/no-img-element -- see the hero comment
                        <img src={item.image || undefined} alt="" className="absolute inset-0 h-full w-full object-cover" />
                      ) : (
                        <Image src={item.image} alt="" fill className="object-cover" sizes="48px" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-zinc-900 truncate">{item.name}</p>
                      <p className="text-zinc-500 tabular-nums">+{money(item.price)}</p>
                    </div>
                    <QtyStepper
                      value={upgradeQty[item.id] ?? 0}
                      onChange={(next) => setUpgradeQty((prev) => ({ ...prev, [item.id]: next }))}
                      label={item.name}
                      max={9}
                    />
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Mobile: the receipt sits below the groups; the sticky bar below carries Add */}
          <div className="lg:hidden">{receipt(false)}</div>
        </div>

        {/* Desktop: sticky receipt with Add / Reset */}
        <div className="hidden lg:block lg:col-span-4 lg:sticky lg:top-6 self-start">{receipt(true)}</div>
      </div>

      {/* The page's own Add bar sits on mobile; the cart pill clears it */}
      <CartPill count={count} total={cartTotalValue} onClick={() => setCartOpen(true)} lifted />

      {cartOpen && (
        <CartDrawer
          cart={cart}
          menuItems={items}
          deals={live}
          storeOpen={storeOpen}
          onClose={() => setCartOpen(false)}
          onAdd={(key) => setCart((p) => changeLineQty(p, key, 1))}
          onRemove={(key) => setCart((p) => changeLineQty(p, key, -1))}
          fulfillmentMode="delivery"
        />
      )}

      {/* Mobile sticky bottom bar */}
      <div className="border lg:hidden fixed bottom-0 inset-x-0 z-40 bg-white border-t border-zinc-200 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <button
          type="button"
          onClick={handleAdd}
          disabled={!complete}
          aria-label={complete ? `Add ${deal.name} to order, ${money(total)}` : undefined}
          className="w-full min-h-[44px] font-bold sm:text-base py-4 rounded-2xl flex items-center justify-center gap-1.5 px-3 transition-all bg-brand-red hover:bg-red-700 active:scale-[0.98] text-white shadow-red-900/20 disabled:bg-zinc-200 disabled:text-zinc-500 disabled:shadow-none disabled:cursor-not-allowed"
        >
          {complete && <ShoppingBag size={18} className="shrink-0" />}
          {/* Only the words may truncate; the price always shows in full */}
          <span className="truncate">{ctaLabel}</span>
          {complete && <span className="shrink-0 tabular-nums">{money(total)}</span>}
        </button>
      </div>
    </>
  )
}
