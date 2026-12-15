'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { AlertCircle } from 'lucide-react'
import { OrderLookupForm } from '@/components/track/OrderLookupForm'
import { LiveStatusCard } from '@/components/track/LiveStatusCard'
import { OrderReceiptCard } from '@/components/track/OrderReceiptCard'
import { isLiveStatus } from '@/lib/account/order-progress'
import type { RawOrderItem } from '@/lib/track/group-order-items'
import { AFTER_PAYMENT_PATH } from '@/lib/post-order-nav'

interface LookupOrder {
  id: string
  status: string
  delivery_status: string | null
  order_type: string | null
  total_amount: number
  created_at: string
  customer_name: string | null
  delivery_address: string | null
  driver_name: string | null
  order_items: RawOrderItem[]
  applied_deals?: { deal_id: string; name: string; type: string; savings: number }[] | null
}

const POLL_MS = 15_000

export default function TrackPage() {
  const [orderId, setOrderId] = useState('')
  const [email, setEmail] = useState('')
  const [order, setOrder] = useState<LookupOrder | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // A magic link carries ?id=…; reading it once at mount avoids an effect that
  // writes three pieces of state on first paint.
  const [autoId] = useState(() => {
    if (typeof window === 'undefined') return ''
    return new URLSearchParams(window.location.search).get('id')?.trim() ?? ''
  })
  // Cleared when the customer asks to look up a different order.
  const [autoDismissed, setAutoDismissed] = useState(false)
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null)
  const activeId = autoDismissed ? '' : autoId

  // email is only passed for manual form lookups (second-factor guard).
  // Auto-run from share links uses ID only (admin-generated, trusted origin).
  const lookup = useCallback(async (id: string, em?: string) => {
    setLoading(true)
    setError(null)
    try {
      const params = new URLSearchParams({ id })
      if (em) params.set('email', em)
      const res = await fetch(`/api/track?${params}`, { cache: 'no-store' })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error ?? 'Lookup failed')
      setOrder(data)
      setUpdatedAt(new Date())
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong')
      setOrder(null)
    } finally {
      setLoading(false)
    }
  }, [])

  // Magic link: run the lookup once after mount, without blocking first paint.
  // The call lands in a promise callback, so no state is written synchronously.
  useEffect(() => {
    if (!activeId) return
    Promise.resolve().then(() => lookup(activeId))
  }, [activeId, lookup])

  // Poll while the order is still moving; stop once it has arrived.
  useEffect(() => {
    if (!order || !orderId || !isLiveStatus(order)) return
    const scheduled = setInterval(() => void lookup(orderId, email || undefined), POLL_MS)
    return () => clearInterval(scheduled)
  }, [order, orderId, email, lookup])

  const showForm = !activeId || Boolean(error)

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!orderId.trim() || !email.trim()) return
    void lookup(orderId.trim(), email.trim())
  }

  return (
    <div className="min-h-[70vh] bg-white text-brand-dark dark:bg-[#0f0d0d] dark:text-white">
      <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
        <div className="mb-5">
          <Link
            href={AFTER_PAYMENT_PATH}
            className="rounded text-xs text-zinc-500 transition-colors hover:text-brand-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red dark:text-zinc-400 dark:hover:text-white"
          >
            ← Back to deals
          </Link>
          <h1 className="mt-1 text-2xl font-bold tracking-tight sm:text-3xl">Track your order</h1>
        </div>

        <div className="grid gap-3.5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:items-start lg:gap-6">
          <div className="min-w-0 space-y-3.5">
            {showForm && (
              <OrderLookupForm
                orderId={orderId}
                email={email}
                onOrderIdChange={setOrderId}
                onEmailChange={setEmail}
                onSubmit={handleSubmit}
                loading={loading}
                error={error}
              />
            )}

            {order && (
              <LiveStatusCard
                status={order.status}
                delivery_status={order.delivery_status}
                order_type={order.order_type}
                driver_name={order.driver_name}
                updatedAt={updatedAt}
                refreshing={loading}
                onRefresh={() => void lookup(orderId, email || undefined)}
              />
            )}
          </div>

          <div className="min-w-0 space-y-3.5 lg:sticky lg:top-24">
            {order ? (
              <>
                <OrderReceiptCard items={order.order_items} totalAmount={order.total_amount} />
                <section className="rounded-2xl border border-zinc-200 bg-white p-5 dark:border-white/10 dark:bg-zinc-900/60">
                  <Link
                    href={`/track/${order.id}`}
                    className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-brand-red px-4 text-sm font-semibold text-white transition-colors hover:bg-red-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-zinc-900"
                  >
                    Open the live tracker
                  </Link>
                  <button
                    type="button"
                    onClick={() => {
                      setOrder(null)
                      setAutoDismissed(true)
                      setError(null)
                    }}
                    className="mt-2.5 inline-flex min-h-[40px] w-full items-center justify-center rounded-lg text-xs font-medium text-zinc-500 transition-colors hover:bg-zinc-100 hover:text-brand-dark dark:text-zinc-500 dark:hover:bg-white/[0.06] dark:hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red"
                  >
                    Look up a different order
                  </button>
                </section>
              </>
            ) : (
              <section className="rounded-2xl border border-zinc-200 bg-white p-5 dark:border-white/10 dark:bg-zinc-900/60">
                <p className="flex items-center gap-2 text-sm font-semibold text-brand-dark dark:text-white">
                  <AlertCircle size={15} aria-hidden="true" className="text-zinc-400" />
                  Where is my order?
                </p>
                <p className="mt-1.5 text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
                  Your order ID and the email you used at checkout both appear in your confirmation email. With them,
                  the live tracker shows each step as it happens.
                </p>
              </section>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
