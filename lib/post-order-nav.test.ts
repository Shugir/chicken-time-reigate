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
})
