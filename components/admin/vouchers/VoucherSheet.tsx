import type { CSSProperties } from 'react'
import { Scissors } from 'lucide-react'
import { brandLogo, DEFAULT_BRAND_MARK } from '@/lib/brand-logo'
import { STANDARD_TERMS, themeColor, validityText, voucherUrl, type Strip } from '@/lib/vouchers/booklet'
import { formatVoucherCode } from '@/lib/vouchers/code'
import { qrPath, type Sheet, type ShopDetails } from '@/lib/vouchers/print'
import './voucher-print.css'

export type PaperLayout = 'a5' | 'a4'

/** The code is 26 units wide with 3 of white around it: millimetres, on paper. */
function VoucherQr({ code }: { code: string }) {
  const { size, path } = qrPath(voucherUrl(code))
  return (
    <svg viewBox="-3 -3 32 32" role="img" aria-label={`QR code for voucher ${formatVoucherCode(code)}`} shapeRendering="crispEdges">
      <path d={path} transform={`scale(${26 / size})`} fill="#000" />
    </svg>
  )
}

function TearOff({ strip }: { strip: Strip }) {
  return (
    <li className="vs-strip">
      <Scissors className="vs-scissors" aria-hidden="true" />
      <div className="vs-offer">
        <p className="vs-value font-heading">{strip.badge && <span className="vs-badge">{strip.badge}</span>}{strip.value}</p>
        {strip.title && <p className="vs-name">{strip.title}</p>}
        <p className="vs-dates">{validityText(strip)}</p>
        <p className="vs-rules">{strip.rules}</p>
        <p className="vs-code">{formatVoucherCode(strip.code)}</p>
      </div>
      <div className="vs-qr"><VoucherQr code={strip.code} /><p>Scan to apply</p></div>
    </li>
  )
}

/** Fewer vouchers on the sheet leave room for larger text. */
const TEXT_SCALE: Record<number, number> = { 2: 1.25, 3: 1.12, 4: 1 }

function VoucherSheet({ sheet: { cover, firstName, strips, perSheet }, shop }: { sheet: Sheet; shop: ShopDetails }) {
  return (
    <article className="voucher-sheet" style={{ '--band': themeColor(cover.theme_key), '--per': perSheet, '--k': TEXT_SCALE[perSheet] } as CSSProperties}>
      <header className="vs-band">
        <span className="vs-logo">
          {/* Drawn as well as set as the background, because browsers can leave backgrounds out of a print. */}
          <svg aria-hidden="true"><rect width="100%" height="100%" fill="#111111" /></svg>
          {/* eslint-disable-next-line @next/next/no-img-element -- printed at its own size; may be any uploaded logo */}
          <img src={brandLogo(shop.logoUrl, DEFAULT_BRAND_MARK)} alt="Chicken Time Reigate" />
        </span>
        <div>
          {firstName && <p className="vs-for">For {firstName}</p>}
          <h2 className={`vs-title font-heading ${cover.title.length > 34 ? 'vs-title-long' : ''}`}>{cover.title}</h2>
          {cover.subtitle && <p>{cover.subtitle}</p>}
          {cover.headline_savings_text && <p className="vs-headline">{cover.headline_savings_text}</p>}
        </div>
      </header>
      <ol className="vs-strips">{strips.map((s, i) => <TearOff key={i} strip={s} />)}</ol>
      <footer className="vs-foot">
        <p>{cover.footer_terms ?? STANDARD_TERMS}</p>
        <p><strong>{['Chicken Time Reigate', shop.address, shop.phone, 'newchickentime.com'].filter(Boolean).join(' · ')}</strong></p>
      </footer>
    </article>
  )
}

/** The sheets as pages: one to an A5 page, or two to an A4 page with marks to cut between them. */
export function VoucherPages({ sheets, layout, shop }: { sheets: Sheet[]; layout: PaperLayout; shop: ShopDetails }) {
  const perPage = layout === 'a4' ? 2 : 1
  const pages = Array.from({ length: Math.ceil(sheets.length / perPage) }, (_, i) => sheets.slice(i * perPage, (i + 1) * perPage))
  return (
    <div className="voucher-pages">
      {pages.map((page, i) => (
        <section key={i} className={`voucher-page voucher-page-${layout}`} aria-label={`Page ${i + 1} of ${pages.length}`}>
          {page.map((sheet, n) => <VoucherSheet key={n} sheet={sheet} shop={shop} />)}
          {layout === 'a4' && <><span className="voucher-crop voucher-crop-top" aria-hidden="true" /><span className="voucher-crop voucher-crop-bottom" aria-hidden="true" /></>}
        </section>
      ))}
    </div>
  )
}
