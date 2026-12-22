/** Staff choice when cancelling an order that used a voucher. */
export function ReinstateVoucherCheckbox({ checked, onChange }: { checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <label className="mb-5 flex min-h-[44px] cursor-pointer items-center gap-3 rounded-xl border border-white/10 bg-white/5 px-3 py-2.5 text-sm text-white">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="h-5 w-5 shrink-0 accent-brand-red" />
      <span>
        Give the voucher back
        <span className="block text-xs text-white/60">The customer can use it on another order.</span>
      </span>
    </label>
  )
}
