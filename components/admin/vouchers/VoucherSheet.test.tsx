import { readFileSync } from 'node:fs'
import path from 'node:path'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import type { Sheet } from '@/lib/vouchers/print'
import { VoucherPages } from './VoucherSheet'

const sheet: Sheet = {
  cover: { title: 'Winter', subtitle: null, headline_savings_text: null, theme_key: 'brand_red', footer_terms: null },
  firstName: null, perSheet: 2,
  strips: [{ code: '000000000018', badge: null, value: '£5 OFF', title: null, subtitle: null, validFrom: '2026-12-22T00:00:00Z', expiresAt: '2027-01-31T23:59:59Z', rules: 'No minimum' }],
}

// The logo is partly white. A drawn rectangle prints even when the browser leaves backgrounds out.
it.each(['a5', 'a4'] as const)('draws a dark box behind the logo on %s', (layout) => {
  const html = renderToStaticMarkup(<VoucherPages sheets={[sheet, sheet]} layout={layout} shop={{ logoUrl: null, address: null, phone: null }} />)
  expect(html.match(/<span class="vs-logo"><svg[^>]*><rect[^>]*fill="#111111"[^>]*><\/rect><\/svg><img /g)).toHaveLength(2)
})

it('keeps the box itself dark on screen and on paper', () => {
  const css = readFileSync(path.join(__dirname, 'voucher-print.css'), 'utf8')
  const rule = /^\.vs-logo \{([^}]*)\}/m.exec(css)![1]
  for (const part of ['background-color: #111111', 'border-radius', ' print-color-adjust: exact', '-webkit-print-color-adjust: exact']) expect(rule).toContain(part)
})
