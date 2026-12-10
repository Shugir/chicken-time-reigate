import { penceToGbp, vatBreakdown, type VatDisplay } from '@/lib/vat'

/**
 * The VAT lines under a total: "Includes VAT (20%): £X.XX", the net, and the VAT number.
 * Renders nothing when VAT display is off. `tone` matches the surface: black thermal slip
 * or the storefront (muted grey, light or dark).
 */
export function VatReceiptLines({
  vat, grossPence, tone = 'slip', showNet = true,
}: {
  vat: VatDisplay | null
  grossPence: number
  tone?: 'slip' | 'muted'
  showNet?: boolean
}) {
  const b = vatBreakdown(vat, grossPence)
  if (!b) return null
  const muted = tone === 'slip' ? '' : 'text-zinc-500 dark:text-zinc-400'
  return (
    <div data-vat-lines className={`tabular-nums ${tone === 'slip' ? 'mt-1' : 'mt-1 text-xs'} ${muted}`}>
      <div className="flex justify-between gap-2">
        <span>{b.label}</span><span>{penceToGbp(b.vatPence)}</span>
      </div>
      {showNet && (
        <div className="flex justify-between gap-2">
          <span>Net (ex VAT)</span><span>{penceToGbp(b.netPence)}</span>
        </div>
      )}
      {b.numberLine && <p className="mt-0.5">{b.numberLine}</p>}
    </div>
  )
}
