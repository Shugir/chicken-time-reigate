'use client'

import { useEffect } from 'react'
import { usePathname } from 'next/navigation'
import toast from 'react-hot-toast'
import { supabase } from '@/lib/supabase-browser'
import { formatVoucherCode, parseVoucherCode } from '@/lib/vouchers/code'
import { addVoucher, MAX_VOUCHERS_PER_ORDER } from '@/lib/vouchers/session'

const WEEK_MS = 7 * 24 * 60 * 60 * 1000

/** Voucher work every storefront page shares. Renders nothing. */
export function VoucherBootstrap() {
  const pathname = usePathname()

  // A scanned or emailed link, /?voucher=CODE, on any page.
  useEffect(() => {
    const url = new URL(window.location.href)
    const scanned = url.searchParams.get('voucher')
    if (scanned === null) return
    // Out of the address bar, so a reload or a shared link does not load it again.
    url.searchParams.delete('voucher')
    window.history.replaceState(window.history.state, '', url)

    const code = parseVoucherCode(scanned)
    if (!code) {
      toast.error('That voucher link does not look right. Please check the code.', { id: 'voucher' })
      return
    }
    if (!addVoucher({ code, source: 'qr_scan' })) {
      toast.error(`You already have ${MAX_VOUCHERS_PER_ORDER} vouchers ready. Remove one at checkout to use this one.`, { id: 'voucher' })
      return
    }
    toast.success(`Voucher ${formatVoucherCode(code)} loaded. We will apply it at checkout.`, { id: 'voucher' })
  }, [pathname])

  // The signup offer, for every way of joining: password, confirmed email or Google. The
  // server decides who gets one; asking once per visit is what retries a failed email.
  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      const user = session?.user
      if (!user || !(Date.now() - Date.parse(user.created_at) < WEEK_MS)) return
      const key = `welcomeVoucher:${user.id}`
      try {
        if (sessionStorage.getItem(key)) return
        sessionStorage.setItem(key, '1')
      } catch {
        // blocked storage: the server ignores repeats
      }
      fetch('/api/vouchers/welcome', { method: 'POST', keepalive: true }).catch(() => {})
    })
    return () => data.subscription.unsubscribe()
  }, [])

  return null
}
