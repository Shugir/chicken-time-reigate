import { headers } from 'next/headers'
import { NextResponse } from 'next/server'
import Stripe from 'stripe'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { applyPaidTransition, type PaidSession } from '@/lib/kitchen/webhook-transition'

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
    await applyPaidTransition(event.data.object as unknown as PaidSession, (orderId, update) =>
      supabaseAdmin.from('orders').update(update).eq('id', orderId).eq('status', 'pending'),
    )
  }

  return NextResponse.json({ received: true })
}
