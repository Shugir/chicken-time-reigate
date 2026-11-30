import { describe, it, expect } from 'vitest'
import { partitionOrders } from './order-partition'

/**
 * The tab badge must be the number of cards in that tab.
 *
 * The count used to be `activeOrders.length` while the list was filtered again at render
 * time, so a decline counted in the badge but never appeared as a card.
 */

const order = (over: { status: string; delivery_status?: string | null; rejection_reason?: string | null }) => ({
  status: over.status,
  delivery_status: over.delivery_status ?? null,
  rejection_reason: over.rejection_reason ?? null,
  created_at: '2026-11-30T09:00:00.000Z',
})

const now = new Date('2026-11-30T09:30:00.000Z')

describe('active count', () => {
  it('equals the number of cards the Active tab renders', () => {
    const list = [
      order({ status: 'pending_approval' }),
      order({ status: 'preparing' }),
      order({ status: 'cancelled', rejection_reason: 'Sold out' }),
      order({ status: 'delivered' }),
    ]
    const { active } = partitionOrders(list, now)
    expect(active.length).toBe(2)
  })

  it('is zero when only terminal orders exist, so the empty state shows', () => {
    const list = [
      order({ status: 'cancelled', rejection_reason: 'Sold out' }),
      order({ status: 'delivered' }),
    ]
    expect(partitionOrders(list, now).active).toHaveLength(0)
  })

  it('puts the declined order in History only, never both', () => {
    const declined = order({ status: 'cancelled', rejection_reason: 'Sold out' })
    const { active, history } = partitionOrders([declined], now)
    expect(active).toHaveLength(0)
    expect(history).toHaveLength(1)
    expect(history[0]).toBe(declined)
  })
})
