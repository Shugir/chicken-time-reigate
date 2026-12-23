'use client'

import Link from 'next/link'
import { ShoppingCart } from 'lucide-react'
import toast from 'react-hot-toast'
import { rememberPlacedOrder } from '@/lib/checkout/placed-order'
import { useCheckoutState } from '@/components/checkout/use-checkout-state'
import { FulfillmentCard } from '@/components/checkout/FulfillmentCard'
import { PostcodeCard } from '@/components/checkout/PostcodeCard'
import { DetailsForm } from '@/components/checkout/DetailsForm'
import { PromoCard } from '@/components/checkout/PromoCard'
import { VoucherCard } from '@/components/checkout/VoucherCard'
import { OrderSummary } from '@/components/checkout/OrderSummary'

/**
 * Checkout. The POST body is unchanged from before the redesign: it is built by
 * buildSubmission() and posted as-is, so the order row, kitchen ticket, Stripe
 * line items and printer payload are all unaffected by this layout.
 */
export default function CheckoutPage() {
  const s = useCheckoutState()

  if (s.hydrated && s.cartItems.length === 0) {
    return (
      <div className="flex min-h-[70vh] flex-col items-center justify-center gap-4 bg-white px-6 text-center dark:bg-[#0f0d0d]">
        <div className="flex h-14 w-14 items-center justify-center rounded-full bg-zinc-100 dark:bg-white/5">
          <ShoppingCart size={26} className="text-zinc-400" aria-hidden="true" />
        </div>
        <p className="text-base font-semibold text-brand-dark dark:text-white">Your cart is empty</p>
        <p className="max-w-xs text-sm text-zinc-500 dark:text-zinc-400">
          Add something from the menu and it will show up here.
        </p>
        <Link
          href="/order"
          className="mt-1 inline-flex min-h-[44px] items-center rounded-xl bg-brand-red px-5 text-sm font-semibold text-white transition-colors hover:bg-red-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red"
        >
          Browse the menu
        </Link>
      </div>
    )
  }

  async function handlePay() {
    const payload = s.buildSubmission()
    if (!payload) return

    s.setSubmitting(true)
    s.setSubmitError(null)
    s.setRefusedDeals(null)
    try {
      const res = await fetch('/api/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const data = await res.json()
      if (res.status === 422 && data.reason) s.voucher.reject(data)
      if (res.status === 409 && Array.isArray(data.deals)) {
        // Shown with a button to remove each deal, so not as a plain error too.
        s.setRefusedDeals(data)
        s.setSubmitting(false)
        return
      }
      // Delivery, collection or all ordering was switched off after this page loaded.
      if (data.code === 'order_mode') s.refreshMode()
      if (!res.ok) throw new Error(data.error ?? 'Checkout failed')
      rememberPlacedOrder(sessionStorage, data.orderId)
      sessionStorage.removeItem('pendingCart')
      sessionStorage.removeItem('pendingDeals')
      window.location.href = data.url
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Something went wrong'
      s.onRewardRejected(msg)
      s.setSubmitError(msg)
      toast.error(msg)
      s.setSubmitting(false)
    }
  }

  return (
    <div className="min-h-[70vh] bg-white text-brand-dark dark:bg-[#0f0d0d] dark:text-white">
      <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
        <div className="mb-5">
          <Link
            href="/order"
            className="text-xs text-zinc-500 transition-colors hover:text-brand-dark dark:text-zinc-400 dark:hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red rounded"
          >
            ← Back to menu
          </Link>
          <h1 className="mt-1 text-2xl font-bold tracking-tight sm:text-3xl">Checkout</h1>
        </div>

        <div className="grid gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:items-start lg:gap-6">
          {/* Left: how, where, who */}
          <div className="min-w-0 space-y-3.5">
            <FulfillmentCard
              orderMode={s.orderMode}
              fulfillmentMode={s.fulfillmentMode}
              onFulfillmentChange={s.setFulfillmentMode}
              scheduleMode={s.scheduleMode}
              onScheduleModeChange={s.setScheduleMode}
              scheduledFor={s.scheduledFor}
              onScheduledForChange={s.setScheduledFor}
              scheduleSlots={s.scheduleSlots}
              storeClosed={Boolean(s.storeClosedBanner)}
              storeClosedBanner={s.storeClosedBanner}
            />

            <PostcodeCard
              isPickup={s.isPickup}
              postcode={s.postcode}
              onPostcodeChange={s.handlePostcodeChange}
              zone={s.zone}
              zoneError={s.zoneError}
              zoneLoading={s.zoneLoading}
              onFindAddress={s.handleFindAddress}
              addressLookupLoading={s.addressLookupLoading}
              savedAddresses={s.savedAddresses}
              selectedAddressId={s.selectedAddressId}
              onSelectAddress={s.selectAddress}
              onUseDifferentAddress={s.useDifferentAddress}
            />

            <DetailsForm
              isPickup={s.isPickup}
              saveAddress={
                s.signedIn && !s.isPickup && s.selectedAddressId === null
                  ? { checked: s.saveAddress, onChange: s.setSaveAddress }
                  : null
              }
              values={{
                customerName: s.customerName,
                customerEmail: s.customerEmail,
                customerPhone: s.customerPhone,
                addressLine1: s.addressLine1,
                city: s.city,
                county: s.county,
                customerNotes: s.customerNotes,
                addressAutoFilled: s.addressAutoFilled,
              }}
              onChange={(patch) => {
                if (patch.customerName !== undefined) s.setCustomerName(patch.customerName)
                if (patch.customerEmail !== undefined) s.setCustomerEmail(patch.customerEmail)
                if (patch.customerPhone !== undefined) s.setCustomerPhone(patch.customerPhone)
                if (patch.addressLine1 !== undefined) s.setAddressLine1(patch.addressLine1)
                if (patch.city !== undefined) s.setCity(patch.city)
                if (patch.county !== undefined) s.setCounty(patch.county)
                if (patch.customerNotes !== undefined) s.setCustomerNotes(patch.customerNotes)
              }}
            />
          </div>

          {/* Right: what you are paying for */}
          <div className="min-w-0 space-y-3.5 lg:sticky lg:top-24">
            <VoucherCard s={s} />

            <PromoCard
              promoCode={s.promoCode}
              onPromoCodeChange={s.setPromoCode}
              onApply={s.handleApplyPromo}
              promoLoading={s.promoLoading}
              promoError={s.promoError}
              promoApplied={s.promoApplied}
              activeReward={s.activeReward}
              dealsBlocked={s.dealsBlocked}
              onSelectReward={s.handleSelectReward}
              displaySubtotal={s.displaySubtotal}
            />

            <OrderSummary
              summary={s.summary}
              deliveryLabel={s.isPickup ? 'Collection' : 'Delivery'}
              deliveryFee={s.deliveryFee}
              baseDeliveryFee={s.baseDeliveryFee}
              freeDeliveryApplied={s.freeDeliveryApplied}
              isPickup={s.isPickup}
              zoneKnown={Boolean(s.zone)}
              promoDiscount={s.promoDiscount}
              promoCode={s.promoApplied?.code ?? null}
              autoPromo={Boolean(s.autoPromo)}
              autoDiscount={s.autoDiscount}
              activeReward={s.activeReward}
              rewardDiscount={s.rewardDiscount}
              voucher={s.voucher.quote && { title: s.voucher.quote.title, discount: s.voucherDiscount }}
              dealSaving={s.displayedDealSaving}
              looseDeals={s.looseDeals}
              total={s.total}
              confirmDetails={s.confirmDetails}
              confirmDetailsError={s.confirmDetailsError}
              onConfirmChange={(checked) => {
                s.setConfirmDetails(checked)
                if (checked) s.setConfirmDetailsError(false)
              }}
              submitting={s.submitting}
              onPay={handlePay}
              submitError={s.submitError}
              dealProblem={s.dealProblem}
              onRemoveDeal={s.removeDeal}
              storeClosed={Boolean(s.storeClosedBanner)}
            />
          </div>
        </div>
      </div>
    </div>
  )
}
