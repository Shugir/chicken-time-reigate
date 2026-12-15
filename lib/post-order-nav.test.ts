import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { AFTER_ADD_DEAL_PATH, AFTER_PAYMENT_PATH } from './post-order-nav'

const root = path.resolve(__dirname, '..')
const src = (file: string) => readFileSync(path.join(root, file), 'utf8')

describe('post-order navigation', () => {
  it('sends customers to /deals after adding a deal and after paying', () => {
    expect(AFTER_ADD_DEAL_PATH).toBe('/deals')
    expect(AFTER_PAYMENT_PATH).toBe('/deals')
  })

  it.each(['components/Deals/DealDetailClient.tsx', 'app/order/deal/[dealId]/page.tsx'])(
    '%s returns to the deals list after adding to the cart',
    (file) => {
      expect(src(file)).toContain('router.replace(AFTER_ADD_DEAL_PATH)')
    },
  )

  it('the order tracking page (Stripe success_url) links on to /deals, not the menu', () => {
    expect(src('components/track/TrackActions.tsx')).toContain('href={AFTER_PAYMENT_PATH}')
    const page = src('app/track/[id]/page.tsx')
    expect(page).toContain('href={AFTER_PAYMENT_PATH}')
    expect(page).toContain('<PurchasePixel order={order} />')
  })

  it('the order lookup page reached from tracking links back to /deals', () => {
    expect(src('app/track/page.tsx')).toContain('href={AFTER_PAYMENT_PATH}')
  })

  // Sweep: nothing a customer sees after paying (Stripe success_url -> /track/[id],
  // its status cards in every state, and the lookup page) may link to the menu.
  it.each([
    'app/track/[id]/page.tsx',
    'app/track/page.tsx',
    'components/track/TrackActions.tsx',
    'components/track/LiveStatusCard.tsx',
    'components/track/TrackHero.tsx',
    'components/track/OrderReceiptCard.tsx',
    'components/track/DestinationCard.tsx',
    'components/track/OrderLookupForm.tsx',
    'lib/track/journey.ts',
  ])('%s has no link or redirect to /order', (file) => {
    expect(src(file)).not.toMatch(/['"`]\/order(?:['"`?#/])/)
  })
})
