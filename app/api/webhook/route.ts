import { headers } from 'next/headers'
import { NextResponse } from 'next/server'
import Stripe from 'stripe'
import { type PaidSession } from '@/lib/kitchen/webhook-transition'
import { isAuthorisedSession } from '@/lib/checkout/confirmation'
import { markPaid } from '@/lib/checkout/confirmation-email'
import { returnReward } from '@/lib/loyalty/award'
import { retrieveCheckoutSession } from '@/lib/kitchen/stripe-adapter'
import { syncStripeRefund } from '@/lib/refunds/stripe-sync'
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
    const payload = event.data.object
    let session = payload as unknown as PaidSession
    // Manual capture completes as `unpaid` with the card held. The event carries only the
    // intent's id, so the hold has to be read back from Stripe: without this, an order whose
    // customer closed the tab stays `pending`, where the kitchen never sees it.
    if (session.payment_status === 'unpaid') {
      const read = await retrieveCheckoutSession(payload.id).catch((err) => {
        console.error('Webhook: could not read the payment session', payload.id, err)
        return null
      })
      if (read?.status !== 'ok') {
        return NextResponse.json({ error: 'Could not verify the payment' }, { status: 500 })
      }
      session = read.session
    }
    // An error status makes Stripe deliver the event again, and every step is repeatable.
    if (!(await markPaid(session, { authorised: isAuthorisedSession(session) }))) {
      return NextResponse.json({ error: 'Order update failed' }, { status: 500 })
    }
    if (!(await commitVoucherForSession(session))) {
      return NextResponse.json({ error: 'Voucher commit failed' }, { status: 500 })
    }
  } else if (event.type === 'checkout.session.expired') {
    // Abandoned or timed out: free the voucher now rather than when its hold lapses.
    const session = event.data.object as unknown as PaidSession
    if (!(await releaseVoucherForSession(session))) {
      return NextResponse.json({ error: 'Voucher release failed' }, { status: 500 })
    }
    const orderId = session.metadata?.orderId
    if (orderId && !(await returnReward(orderId))) {
      return NextResponse.json({ error: 'Reward return failed' }, { status: 500 })
    }
  } else if (event.type === 'refund.created' || event.type === 'refund.updated' || event.type === 'refund.failed') {
    // Every refund on the account, including the ones made in this app.
    if (!(await syncStripeRefund(event.data.object.id, event.type === 'refund.created'))) {
      return NextResponse.json({ error: 'Refund sync failed' }, { status: 500 })
    }
  }

  return NextResponse.json({ received: true })
}
