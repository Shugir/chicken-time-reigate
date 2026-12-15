import { describe, it, expect } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { LiveStatusCard } from './LiveStatusCard'

/**
 * Renders the real status card for each state the customer can hit, so the words in the
 * brief are pinned to the actual markup — not to the model behind it. The model has its
 * own tests (lib/track/journey.test.ts); this proves the card uses them.
 */

const base = {
  delivery_status: null as string | null,
  order_type: 'delivery' as string | null,
  driver_name: null as string | null,
  updatedAt: null as Date | null,
  refreshing: false,
  onRefresh: () => {},
}

const render = (over: Partial<typeof base> & { status: string; rejectionReason?: string | null; acceptedAt?: string | null }) =>
  renderToStaticMarkup(LiveStatusCard({ ...base, ...over }))

/** The <li> whose aria-current marks it as the current step. */
const currentStep = (html: string) => {
  const match = html.match(/aria-current="step"[^>]*>([\s\S]*?)<\/li>/)
  return match ? match[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() : null
}

describe('LiveStatusCard — waiting for the kitchen', () => {
  it('says it is waiting, and that the hold is not a charge', () => {
    const html = render({ status: 'pending_approval' })
    expect(html).toContain('Waiting for kitchen to accept')
    expect(html).toContain('card hold will only be charged once accepted')
    expect(html).toContain('Order received')
    expect(html).toContain('Order accepted')
    // The step still to come is the one marked current, so it can pulse.
    expect(currentStep(html)).toContain('Order accepted')
  })
})

describe('LiveStatusCard — accepted', () => {
  it('confirms acceptance and shows the kitchen step as current for delivery', () => {
    const html = render({ status: 'preparing', acceptedAt: '2026-11-30T06:22:00.000Z' })
    expect(html).toContain('Order accepted — now in the kitchen')
    expect(currentStep(html)).toContain('In the kitchen')
    // The five delivery milestones, in order.
    for (const label of ['Order received', 'Accepted', 'In the kitchen', 'Out for delivery', 'Delivered']) {
      expect(html).toContain(label)
    }
    // Acceptance time, with tabular figures so the digits do not jitter.
    expect(html).toMatch(/Accepted <\/?[^>]*>\s*06:22|Accepted\s*06:22/)
  })

  it('uses collection wording for a pickup order', () => {
    const html = render({ status: 'preparing', order_type: 'pickup' })
    expect(html).toContain('Ready for collection')
    expect(html).toContain('Collected')
    expect(html).not.toContain('Out for delivery')
  })
})

describe('LiveStatusCard — ready and out', () => {
  it('moves a ready delivery order to Out for delivery', () => {
    expect(currentStep(render({ status: 'ready' }))).toContain('Out for delivery')
  })

  it('names the driver on the out-for-delivery step', () => {
    const html = render({ status: 'dispatched', delivery_status: 'out_for_delivery', driver_name: 'Sam' })
    expect(html).toContain('Driver:')
    expect(html).toContain('Sam')
  })

  it('shows a delivered order complete', () => {
    const html = render({ status: 'delivered', delivery_status: 'delivered' })
    expect(html).toContain('Delivered. Enjoy your meal.')
    expect(currentStep(html)).toBeNull()
  })
})

describe('LiveStatusCard — declined', () => {
  it('shows a two-step decline with the reason and the money reassurance', () => {
    const html = render({ status: 'cancelled', rejectionReason: 'Kitchen closed early' })

    expect(html).toContain('Order declined by the kitchen')
    expect(html).toContain('Declined')
    expect(html).toContain('Order received')
    expect(html).toContain('Order declined')
    expect(html).toContain('Kitchen closed early')
    expect(html).toContain('Your card authorisation has been released — you have not been charged.')
    expect(html).toContain('Browse deals')
    expect(html).toMatch(/href="\/deals"/)
    expect(html).not.toMatch(/href="\/order"/)
  })

  it('shows no forward delivery milestones at all', () => {
    const html = render({ status: 'cancelled', rejectionReason: 'Kitchen closed early' })
    for (const step of ['In the kitchen', 'Out for delivery', 'Delivered', 'Ready for collection', 'Collected']) {
      expect(html).not.toContain(step)
    }
  })

  it('falls back calmly when the kitchen gave no reason', () => {
    const html = render({ status: 'cancelled', rejectionReason: null })
    expect(html).toContain('Reason not given')
    expect(html).toContain('did not give a reason')
    // Still reassures about the money.
    expect(html).toContain('not been charged')
  })

  it('calls a cancellation after dispatch "Order cancelled", not a decline', () => {
    const html = render({ status: 'cancelled', delivery_status: 'out_for_delivery' })
    expect(html).toContain('Order cancelled')
    expect(html).not.toContain('Order declined by the kitchen')
  })
})

describe('LiveStatusCard — access', () => {
  it('names the progress list for screen readers', () => {
    const html = render({ status: 'preparing' })
    expect(html).toMatch(/aria-label="Order progress: In the kitchen"/)
  })
})
