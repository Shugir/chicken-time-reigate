import { describe, it, expect } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { ActiveOrderCard } from '@/components/account/ActiveOrderCard'
import type { Order, OrderItem } from '@/components/account/types'

/**
 * Renders the real card, not a copy of its logic: the unit tests prove the
 * grouping rule, and this proves the card actually uses it. `react-dom/server`
 * is already a dependency, so no test renderer is added for this.
 */

function item(over: Partial<OrderItem> & { id: string }): OrderItem {
  return {
    menu_item_id: null,
    item_name: 'Chicken Meal',
    quantity: 1,
    unit_price: 4.5,
    extras: null,
    removals: null,
    spicy_level: null,
    additions: null,
    notes: null,
    ...over,
  }
}

function order(over: Partial<Order> = {}): Order {
  return {
    id: 'c1a2b3c4-d5e6-4f70-8192-a3b4c5d6e7f8',
    status: 'preparing',
    order_type: 'delivery',
    delivery_status: 'pending',
    total_amount: 25.99,
    created_at: new Date('2026-11-27T11:52:00Z').toISOString(),
    customer_name: 'Jane Smith',
    customer_phone: null,
    delivery_address: '12 Bell Street',
    delivery_postcode: 'RH2 9AE',
    customer_notes: null,
    promo_code_used: null,
    discount_applied: 0,
    applied_deals: [{ deal_id: 'd1', name: 'Family Bucket', type: 'bundle', savings: 47.01 }],
    order_items: Array.from({ length: 6 }, (_, i) => item({ id: `row-${i}` })),
    ...over,
  }
}

function render(over: Partial<Order> = {}) {
  return renderToStaticMarkup(
    <ActiveOrderCard
      order={order(over)}
      now={new Date('2026-11-27T12:00:00Z')}
      onReorder={() => {}}
      reorderBusy={false}
    />,
  )
}

describe('ActiveOrderCard', () => {
  it('shows a six-row deal as one grouped line', () => {
    const html = render()

    expect(html).toContain('6×')
    expect(html).toContain('Chicken Meal')
    // One line for six rows: the old card printed six "1×" entries.
    expect(html.match(/Chicken Meal/g)).toHaveLength(1)
  })

  it('hides per-line prices when the lines cost more than was paid', () => {
    const html = render()

    expect(html).not.toContain('£27.00')
    expect(html).toContain('Deal pricing applied')
    // The true total still shows: the customer must always see what they paid.
    expect(html).toContain('£25.99')
  })

  it('shows real prices when the lines do add up', () => {
    const html = render({
      total_amount: 27,
      applied_deals: null,
      order_items: Array.from({ length: 6 }, (_, i) => item({ id: `row-${i}` })),
    })

    expect(html).toContain('£27.00')
    expect(html).not.toContain('Deal pricing applied')
  })

  it('labels a rejected order Declined, with the reason, not as live', () => {
    const html = render({ status: 'cancelled', delivery_status: 'cancelled', rejection_reason: 'Sold out of wings' })

    expect(html).toContain('Declined')
    expect(html).toContain('Sold out of wings')
    // The card explains the money too: the hold was released, nothing was charged.
    expect(html).toContain('authorisation has been released')
  })

  it('says the kitchen gave no reason rather than leaving the reason blank', () => {
    const html = render({ status: 'cancelled', delivery_status: 'cancelled', rejection_reason: null })
    expect(html).toContain('Reason not given')
    expect(html).toContain('did not give a reason')
  })

  it('names an order waiting on the kitchen, matching /track', () => {
    const html = render({ status: 'pending_approval', delivery_status: null })
    expect(html).toContain('Waiting')
  })

  it('names an accepted order as in the kitchen', () => {
    const html = render({ status: 'preparing', delivery_status: 'pending' })
    expect(html).toContain('In the kitchen')
  })
})
