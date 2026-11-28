import { headers } from 'next/headers'
import { NextResponse } from 'next/server'
import Stripe from 'stripe'
import { supabaseAdmin } from '@/lib/supabase-admin'
import {
  statusForPaidOrder,
  shouldApplyPaidTransition,
  type PaidSession,
} from '@/lib/kitchen/webhook-transition'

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
    const session = event.data.object as unknown as PaidSession
    const orderId = shouldApplyPaidTransition(session)

    if (orderId) {
      // Idempotent by construction: the update only fires for an order still in
      // `pending`, so Stripe re-delivering the event (it retries for 3 days)
      // cannot re-run the transition. `paid` means the money was captured, so the
      // order goes straight to the kitchen; anything else means it was only
      // authorised (manual capture) and waits for the shop.
      await supabaseAdmin
        .from('orders')
        .update({ status: statusForPaidOrder(session.payment_status ?? 'unpaid') })
        .eq('id', orderId)
        .eq('status', 'pending')
    }
  }

  return NextResponse.json({ received: true })
}
