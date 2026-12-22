import { headers } from 'next/headers'
import { NextResponse } from 'next/server'
import Stripe from 'stripe'
import { type PaidSession } from '@/lib/kitchen/webhook-transition'
import { markPaid } from '@/lib/checkout/confirmation-email'
import { commitVoucherForSession, releaseVoucherForSession } from '@/lib/vouchers/lifecycle'

export const dynamic = 'force-dynamic'

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!, {
  apiVersion: '2026-05-27.dahlia',
})

export async function POST(req: Request) {
  const body = await req.text()
  const signature = (await headers()).get('stripe-signature') as string

  let event: Stripe.Event

  try {
    event = stripe.webhooks.constructEvent(body, signature, process.env.STRIPE_WEBHOOK_SECRET!)
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown error'
    console.error(`Webhook Error: ${message}`)
    return NextResponse.json({ error: `Webhook Error: ${message}` }, { status: 400 })
  }

  if (event.type === 'checkout.session.completed') {
    // Idempotent by construction: the update only fires for an order still in
    // `pending`, so Stripe re-delivering the event (it retries for 3 days) cannot
    // re-run the transition. The same shared transition serves the redirect
    // confirmation in /api/checkout/confirm, so the two paths never double-process.
    // No customer email here unless auto-accept skips the kitchen: see lib/checkout/confirmation-email.ts.
    const session = event.data.object as unknown as PaidSession
    await markPaid(session)
    // An error status makes Stripe deliver the event again, and every step is repeatable.
    if (!(await commitVoucherForSession(session))) {
      return NextResponse.json({ error: 'Voucher commit failed' }, { status: 500 })
    }
  } else if (event.type === 'checkout.session.expired') {
    // Abandoned or timed out: free the voucher now rather than when its hold lapses.
    if (!(await releaseVoucherForSession(event.data.object as unknown as PaidSession))) {
      return NextResponse.json({ error: 'Voucher release failed' }, { status: 500 })
    }
  }

  return NextResponse.json({ received: true })
}
