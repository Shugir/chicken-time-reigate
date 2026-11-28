/**
 * "Your Selection" receipt rules: which slot rows start open and what a collapsed row shows.
 * Kept pure so the scrolling behaviour and the extras badge are covered by tests rather than
 * only by eye on a long deal.
 */

/**
 * Slots whose unit list is open by default.
 *
 * A filled slot starts collapsed: a 25-unit deal would otherwise push the Total and Add button
 * off-screen. A slot that still needs a choice starts open, because that is the work left to do.
 */
export function defaultOpenSlots(filledCounts: number[], minQtys: number[]): Set<number> {
  const open = new Set<number>()
  filledCounts.forEach((count, gi) => {
    if (count < (minQtys[gi] ?? 0)) open.add(gi)
  })
  return open
}

/** Whether a slot header offers a chevron: only a slot holding units has anything to expand. */
export function canToggleSlot(filledCount: number): boolean {
  return filledCount > 0
}

/** The "+£X.XX" badge for a collapsed slot, or '' when its units carry no paid extras. */
export function slotExtrasLabel(extras: number[]): string {
  const sum = Math.round(extras.reduce((s, n) => s + n, 0) * 100) / 100
  return sum === 0 ? '' : `+£${sum.toFixed(2)}`
}
