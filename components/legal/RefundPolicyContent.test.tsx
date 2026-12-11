import { describe, it, expect } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { RefundPolicyContent } from './RefundPolicyContent'

const store = {
  storeName: 'Test Takeaway', address: '9 Market Row, Testville TE1 2ST',
  phone: '01234 567890', email: 'help@test.example',
}

describe('RefundPolicyContent', () => {
  const html = renderToStaticMarkup(<RefundPolicyContent {...store} />)

  it('covers no returns, cancellations, missing items and refund timing', () => {
    expect(html).toContain('Returns &amp; Refund Policy')
    expect(html).toContain('No returns on fresh food')
    expect(html).toContain('Consumer Contracts')
    expect(html).toContain('before our kitchen accepts it')
    expect(html).toContain('Missing, wrong or damaged items')
    expect(html).toContain('order reference number')
    expect(html).toContain('5 to 10 working days')
    expect(html).toContain('Stripe')
  })

  it('shows the store details it is given', () => {
    expect(html).toContain('Test Takeaway')
    expect(html).toContain('9 Market Row, Testville TE1 2ST')
    expect(html).toContain('href="tel:01234567890"')
    expect(html).toContain('href="mailto:help@test.example"')
  })

  it('invents nothing when details are blank: no placeholder phone, address or email', () => {
    const bare = renderToStaticMarkup(<RefundPolicyContent storeName="Test Takeaway" address={null} phone={null} email={null} />)
    expect(bare).not.toMatch(/tel:|mailto:|01737|High Street|@/)
    expect(bare).toContain('href="/contact"')
  })
})
