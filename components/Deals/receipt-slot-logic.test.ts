import { describe, it, expect } from 'vitest'
import { canToggleSlot, defaultOpenSlots, slotExtrasLabel } from './receipt-slot-logic'

describe('defaultOpenSlots', () => {
  it('collapses every filled slot so a long deal opens compact', () => {
    // VARIETY BUCKET 8PCS: 8 + 8 + 8 + 4 + 1 units, all filled
    const filled = [8, 8, 8, 4, 1]
    const mins = [8, 8, 8, 4, 1]
    expect([...defaultOpenSlots(filled, mins)]).toEqual([])
  })
  it('keeps a slot that still needs a choice open', () => {
    const open = defaultOpenSlots([4, 2, 4, 0], [4, 2, 4, 1])
    expect([...open]).toEqual([3])
  })
  it('keeps a partly filled slot open when it is short of its minimum', () => {
    const open = defaultOpenSlots([1, 3], [3, 3])
    expect([...open]).toEqual([0])
  })
  it('treats a slot as filled once it reaches its minimum, even if it allows more', () => {
    expect([...defaultOpenSlots([1, 2], [1, 1])]).toEqual([])
  })
  it('treats a missing minimum as 0, so an empty slot stays open only when it is required', () => {
    expect([...defaultOpenSlots([0], [undefined as unknown as number])]).toEqual([])
    expect([...defaultOpenSlots([0], [1])]).toEqual([0])
  })
})

describe('canToggleSlot', () => {
  it('offers a chevron only when the slot holds units', () => {
    expect(canToggleSlot(4)).toBe(true)
    expect(canToggleSlot(0)).toBe(false)
  })
})

describe('slotExtrasLabel', () => {
  it('is empty when no unit in the slot carries a paid extra', () => {
    expect(slotExtrasLabel([0, 0, 0])).toBe('')
    expect(slotExtrasLabel([])).toBe('')
  })
  it('shows the summed paid extras as a badge', () => {
    expect(slotExtrasLabel([1.5, 0, 0.95])).toBe('+£2.45')
  })
  it('ignores discounts that cancel the extras', () => {
    expect(slotExtrasLabel([1, -1])).toBe('')
  })
  it('rounds floating point noise to 2dp', () => {
    expect(slotExtrasLabel([0.1, 0.2])).toBe('+£0.30')
  })
})
