import { describe, it, expect } from 'vitest'
import { countedQty, defaultQty, isSelectionComplete, preselectQty, selectableOptions, setItemQty, slotQty, stepperState, unitNumbers, upgradesTotal } from './deal-slot-picker-logic'

describe('slotQty', () => {
  it('sums qty across picks', () => {
    expect(slotQty([{ item_id: 'a', qty: 2 }, { item_id: 'b', qty: 1 }])).toBe(3)
  })
  it('is 0 for no picks', () => {
    expect(slotQty([])).toBe(0)
  })
})

describe('isSelectionComplete', () => {
  it('is false when a required slot is under min_qty', () => {
    const groups = [{ min_qty: 1, max_qty: 1 }, { min_qty: 1, max_qty: 2 }]
    const picks = { 0: [{ item_id: 'a', qty: 1 }], 1: [] }
    expect(isSelectionComplete(groups, picks)).toBe(false)
  })
  it('is true when every slot is within [min_qty, max_qty]', () => {
    const groups = [{ min_qty: 1, max_qty: 1 }, { min_qty: 1, max_qty: 2 }]
    const picks = { 0: [{ item_id: 'a', qty: 1 }], 1: [{ item_id: 'b', qty: 2 }] }
    expect(isSelectionComplete(groups, picks)).toBe(true)
  })
  it('is false when a slot exceeds max_qty', () => {
    const groups = [{ min_qty: 1, max_qty: 1 }]
    const picks = { 0: [{ item_id: 'a', qty: 2 }] }
    expect(isSelectionComplete(groups, picks)).toBe(false)
  })
  it('treats a missing group entry as zero picks (e.g. an optional min_qty: 0 slot nobody touched)', () => {
    const groups = [{ min_qty: 0, max_qty: 1 }]
    expect(isSelectionComplete(groups, {})).toBe(true)
  })
})

describe('upgradesTotal', () => {
  it('sums price times qty and rounds to 2dp', () => {
    expect(upgradesTotal([{ price: 1.1, qty: 3 }, { price: 0.5, qty: 1 }])).toBe(3.8)
  })
  it('is 0 for no upgrades', () => {
    expect(upgradesTotal([])).toBe(0)
  })
})

describe('defaultQty', () => {
  it('uses the minimum when the slot asks for more than one', () => {
    expect(defaultQty(3)).toBe(3)
  })
  it('falls back to one when min_qty is 0 or missing', () => {
    expect(defaultQty(0)).toBe(1)
    expect(defaultQty(undefined)).toBe(1)
    expect(defaultQty(null)).toBe(1)
  })
})

describe('preselectQty', () => {
  it('preselects the single item at min_qty 1', () => {
    expect(preselectQty(1, 1, 1)).toBe(1)
  })
  it('preselects the single item up to min_qty 3', () => {
    expect(preselectQty(1, 3, 3)).toBe(3)
  })
  it('preselects one when min_qty is 0 or missing', () => {
    expect(preselectQty(1, 0, 2)).toBe(1)
    expect(preselectQty(1, undefined, 2)).toBe(1)
  })
  it('never fills past max_qty', () => {
    expect(preselectQty(1, 5, 2)).toBe(2)
  })
  it('leaves multi-option slots empty', () => {
    expect(preselectQty(2, 1, 2)).toBe(0)
    expect(preselectQty(4, 3, 4)).toBe(0)
  })
  it('leaves a slot with no available items empty', () => {
    expect(preselectQty(0, 1, 1)).toBe(0)
  })
})

describe('Reset all restoring the standard fill', () => {
  // The builder rebuilds picks from a fresh build, then refills single-item slots. Every
  // slot filled from a standard fill satisfies the slot's minimum, so a reset is complete.
  const groups = [{ min_qty: 1, max_qty: 1 }, { min_qty: 3, max_qty: 3 }, { min_qty: 1, max_qty: 2 }]
  // Available items per slot: one, one, and two (a real choice, so it stays empty)
  const fills = [1, 1, 2].map((availableItems, gi) => {
    const qty = preselectQty(availableItems, groups[gi].min_qty, groups[gi].max_qty)
    return Array.from({ length: qty }, () => ({ item_id: `i${gi}`, qty: 1 }))
  })
  const reset = Object.fromEntries(fills.map((f, gi) => [gi, f]))

  it('refills the single-option slots and leaves the multi-option slot empty', () => {
    expect(reset[0]).toHaveLength(1)
    expect(reset[1]).toHaveLength(3)
    expect(reset[2]).toHaveLength(0)
  })
  it('leaves the reset build complete only once the real choices are made', () => {
    // A multi-option slot is still the customer's to fill, so straight after a reset the build
    // is deliberately incomplete: single-item slots must not mask a slot that needs a choice.
    expect(isSelectionComplete(groups, reset)).toBe(false)
    expect(isSelectionComplete(groups, { ...reset, 2: [{ item_id: 'i2', qty: 1 }] })).toBe(true)
  })
  it('fills the single-option slots fully, so they never hold the build back', () => {
    const onlyStandard = [{ min_qty: 1, max_qty: 1 }, { min_qty: 3, max_qty: 3 }]
    const filled = Object.fromEntries([1, 1].map((n, gi) => [gi, Array.from({ length: preselectQty(n, onlyStandard[gi].min_qty) }, () => ({ item_id: `i${gi}`, qty: 1 }))]))
    expect(isSelectionComplete(onlyStandard, filled)).toBe(true)
  })
})

describe('slot options and completion', () => {
  // The defect: an unavailable product still counted as a slot option, so a slot offering
  // five bottles where only two are sellable looked like a choice and stopped the CTA.
  const bottle = (id: string, available = true) => ({ id, is_available: available })

  it('counts only options in stock, so a hidden product cannot make a slot look like a choice', () => {
    const options = [bottle('cola'), bottle('tango', false), bottle('pepsi', false)]
    expect(selectableOptions(options).map((o) => o.id)).toEqual(['cola'])
  })

  it('preselects the only sellable option and completes the deal', () => {
    const groups = [{ min_qty: 1, max_qty: 1 }]
    const options = [bottle('cola'), bottle('tango', false)]
    const qty = preselectQty(selectableOptions(options).length, 1, 1)
    expect(qty).toBe(1)
    expect(isSelectionComplete(groups, { 0: [{ item_id: 'cola', qty }] })).toBe(true)
  })

  it('offers every product the slot renders, and each one unlocks the CTA on its own', () => {
    const rendered = ['cola', 'tango', 'pepsi', 'diet', 'max'].map((id) => bottle(id))
    const options = selectableOptions(rendered)
    expect(options).toHaveLength(5)
    // Every rendered product satisfies a min 1 / max 1 slot when it is the pick.
    for (const option of options) {
      expect(isSelectionComplete([{ min_qty: 1, max_qty: 1 }], { 0: [{ item_id: option.id, qty: 1 }] })).toBe(true)
    }
  })

  it('treats a slot whose only named product is unavailable as having nothing to offer', () => {
    const options = selectableOptions([bottle('diet', false)])
    expect(options).toHaveLength(0)
    // Nothing sellable means nothing to preselect: the CTA correctly stays shut rather
    // than the slot being silently auto-filled with a product that cannot be sold.
    expect(preselectQty(options.length, 1, 1)).toBe(0)
  })
})

describe('countedQty', () => {  it('counts every slot when none are included as standard', () => {
    const groups = [{ min_qty: 1, max_qty: 1 }, { min_qty: 1, max_qty: 2 }]
    const picks = { 0: [{ item_id: 'a', qty: 1 }], 1: [{ item_id: 'b', qty: 2 }] }
    expect(countedQty(picks, groups)).toBe(3)
  })
  it('leaves out the slots filled as standard', () => {
    const groups = [{ min_qty: 1, max_qty: 1 }, { min_qty: 1, max_qty: 2 }]
    const picks = { 0: [{ item_id: 'a', qty: 1 }], 1: [] }
    expect(countedQty(picks, groups, new Set([0]))).toBe(0)
  })
})

describe('stepperState', () => {
  it('cannot go below the slot minimum', () => {
    expect(stepperState(1, 1, 4)).toEqual({ canDecrement: false, canIncrement: true, hint: 'Min' })
  })
  it('can go up and down between the minimum and the maximum', () => {
    expect(stepperState(2, 1, 4)).toEqual({ canDecrement: true, canIncrement: true, hint: '' })
  })
  it('stops adding once the slot is full', () => {
    expect(stepperState(4, 1, 4)).toEqual({ canDecrement: true, canIncrement: false, hint: 'Full' })
  })
  it('never lets the last unit of a slot be stepped away, even when min_qty is 0', () => {
    expect(stepperState(1, 0, 4).canDecrement).toBe(false)
    expect(stepperState(0, 0, 4).canDecrement).toBe(false)
  })
  it('treats a missing max_qty as no ceiling', () => {
    expect(stepperState(99, 1, undefined).canIncrement).toBe(true)
  })
  it('fills a slot with min 0 up to one unit', () => {
    expect(stepperState(0, undefined, 2)).toEqual({ canDecrement: false, canIncrement: true, hint: 'Min' })
  })
})

describe('setItemQty', () => {
  const make = (n: number) => ({ uid: `new${n}`, item_id: 'b' })
  it('adds units of the item only', () => {
    const units = [{ uid: 'a1', item_id: 'a' }]
    expect(setItemQty(units, 'b', 2, make)).toEqual([{ uid: 'a1', item_id: 'a' }, { uid: 'new0', item_id: 'b' }, { uid: 'new1', item_id: 'b' }])
  })
  it('keeps the units that already exist, so their customisations survive a step', () => {
    const units = [{ uid: 'b1', item_id: 'b', notes: 'Hot' }, { uid: 'b2', item_id: 'b' }, { uid: 'a1', item_id: 'a' }]
    const out = setItemQty(units, 'b', 1, make)
    expect(out.filter((u) => u.item_id === 'b')).toEqual([{ uid: 'b1', item_id: 'b', notes: 'Hot' }])
    expect(out.some((u) => u.item_id === 'a')).toBe(true)
  })
  it('drops the extra units when stepping back to zero', () => {
    expect(setItemQty([{ uid: 'b1', item_id: 'b' }], 'b', 0, make)).toEqual([])
  })
})

describe('unitNumbers', () => {
  it('numbers each item from one within its slot', () => {
    expect(unitNumbers([{ item_id: 'a' }, { item_id: 'a' }, { item_id: 'b' }, { item_id: 'a' }])).toEqual([1, 2, 1, 3])
  })
  it('is empty for an empty slot', () => {
    expect(unitNumbers([])).toEqual([])
  })
})
