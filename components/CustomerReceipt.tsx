'use client'

import { VatReceiptLines } from './VatReceiptLines'
import { contactValue, useStoreSnapshot } from '@/lib/use-vat-display'
import { vatDisplay } from '@/lib/vat'
import type { VatDisplay } from '@/lib/vat'
import {
  formatTime, formatDateMedium,
} from '@/lib/utils/format-date'
import { buildTicket, dealPricesOf, receiptCharges, type TicketItem, type AppliedDeal } from '@/lib/orders/ticket-model'

export interface ReceiptOrder {
  id: string
  created_at: string
  order_type?: string | null
  customer_name: string | null
  customer_phone: string | null
  delivery_address: string | null
  delivery_postcode: string | null
  customer_notes: string | null
  total_amount: number
  /** What delivery cost. Missing on older orders. */
  delivery_fee?: number | string | null
  order_items?: TicketItem[]
  /** The deals the server matched, so the receipt can name each box and its saving. */
  applied_deals?: AppliedDeal[] | null
}

/**
 * `vat`: pass it to render deterministically (tests); omitted, the receipt reads the
 * store's VAT settings itself, so every print view (receipts, kitchen, dispatch) agrees.
 */
export function CustomerReceipt({ order, vat, phone }: {
  order: ReceiptOrder
  vat?: VatDisplay | null
  /** Store phone for the header; omitted, read from store settings. Blank prints no line. */
  phone?: string | null
}) {
  const store = useStoreSnapshot()
  const shownVat = vat === undefined ? vatDisplay(store) : vat
  const storePhone = contactValue(phone === undefined ? store?.contact_phone : phone)
  const date = new Date(order.created_at)
  const items = order.order_items ?? []
  const isPickup = (order.order_type ?? 'delivery') === 'pickup'

  // One model for every slip: each deal box with its contents, then standalone items
  // with identical uncustomised rows merged. This used to walk the raw rows, which
  // printed a legacy order as 29 ungrouped "1x" lines and dropped its saving.
  //
  // The saving is the contents' worth minus the box price the order recorded, never
  // applied_deals' figure: that records what the matcher found across the whole flat
  // unit list, which can be a different deal from the one in the cart.
  const appliedDeals = order.applied_deals ?? []
  const ticket = buildTicket(items, {
    customerNotes: order.customer_notes,
    dealNames: Object.fromEntries(appliedDeals.map((d) => [d.deal_id, d.name])),
    dealPrices: dealPricesOf(items),
    appliedDeals,
  })
  const totalSaving = ticket.saving
  const itemsValue = ticket.itemsValue
  const charges = receiptCharges({
    itemsTotal: itemsValue - totalSaving, total: order.total_amount, deliveryFee: order.delivery_fee, pickup: isPickup,
  })

  return (
    <div className="receipt-print hidden print:block w-[80mm] text-black bg-white font-mono text-xs p-3">
      {isPickup && (
        <div className="text-center mb-2 border-b-2 border-black pb-2">
          <p className="font-black text-base tracking-widest uppercase">*** COLLECTION ***</p>
        </div>
      )}
      <div className="text-center mb-3">
        <p className="font-black text-sm tracking-widest uppercase">New Chicken Time</p>
        <p className="font-black text-sm tracking-widest uppercase">Reigate</p>
        {storePhone && <p className="text-xs mt-1">{storePhone}</p>}
        <p className="text-xs">newchickentime.com</p>
      </div>
      <div className="border-t border-dashed border-black my-2" />
      <div className="flex justify-between mb-0.5">
        <span>Order</span>
        <span className="font-black">#{order.id.slice(-6).toUpperCase()}</span>
      </div>
      <div className="flex justify-between mb-0.5">
        <span>Date</span>
        <span>{formatDateMedium(date)}</span>
      </div>
      <div className="flex justify-between mb-0.5">
        <span>Time</span>
        <span>{formatTime(date)}</span>
      </div>
      {order.customer_name && (
        <div className="flex justify-between mb-0.5">
          <span>Customer</span>
          <span className="font-bold">{order.customer_name}</span>
        </div>
      )}
      {order.customer_phone && (
        <div className="flex justify-between mb-0.5">
          <span>Phone</span>
          <span>{order.customer_phone}</span>
        </div>
      )}
      <div className="border-t border-dashed border-black my-2" />
      <div className="mb-2">
        {/* Deal boxes first: name, price, contents and the customisations inside each. */}
        {ticket.packs.map((pack) => (
          <div key={`${pack.dealId}#${pack.instance ?? ''}`} className="mb-2 border border-black px-1.5 py-1">
            <div className="flex justify-between font-bold">
              <span>{pack.quantity}x {pack.name}</span>
              <span>£{(pack.linesValue - pack.saving).toFixed(2)}</span>
            </div>
            <div className="pl-1" style={{ fontSize: '10px' }}>
              {pack.lines.map((line) => (
                <div key={line.key} className="mb-1">
                  <div className="flex justify-between">
                    <span className="font-semibold">{line.quantity}x {line.name}</span>
                  </div>
                  {line.removals.map((r) => (
                    <span key={r} className="block font-black uppercase">{r}</span>
                  ))}
                  {line.customisations.filter((c) => !c.startsWith('NO ')).map((c) => (
                    <span key={c} className="block font-semibold">{c}</span>
                  ))}
                  {line.notes && <span className="block italic">{line.notes}</span>}
                </div>
              ))}
            </div>
            {pack.saving > 0 && (
              <div className="flex justify-between font-bold" style={{ fontSize: '10px' }}>
                <span>Deal saving</span>
                <span>-£{pack.saving.toFixed(2)}</span>
              </div>
            )}
          </div>
        ))}

        {/* Then everything else, identical rows merged, each customisation on its own line. */}
        {ticket.individuals.lines.length > 0 && (
          <div className="mb-2">
            {ticket.packs.length > 0 && (
              <p className="font-black text-xs uppercase tracking-widest mb-1">Individual items</p>
            )}
            {ticket.individuals.lines.map((line) => (
              <div key={line.key} className="mb-1">
                <div className="flex justify-between">
                  <span className="font-bold">{line.quantity}x {line.name}</span>
                  <span className="font-bold">£{line.lineTotal.toFixed(2)}</span>
                </div>
                <div className="flex justify-between text-gray-500 pl-2" style={{ fontSize: '10px' }}>
                  <span>@ £{line.unitPrice.toFixed(2)} each</span>
                </div>
                {line.removals.map((r) => (
                  <div key={r} className="pl-2 font-black uppercase" style={{ fontSize: '10px' }}>{r}</div>
                ))}
                {line.customisations.filter((c) => !c.startsWith('NO ')).map((c) => (
                  <div key={c} className="pl-2 text-gray-600" style={{ fontSize: '10px' }}>{c}</div>
                ))}
                {line.notes && (
                  <div className="pl-2 text-gray-600 italic" style={{ fontSize: '10px' }}>{line.notes}</div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
      <div className="border-t border-dashed border-black my-2" />
      <div className="flex justify-between mb-0.5">
        <span>Subtotal</span>
        <span>£{itemsValue.toFixed(2)}</span>
      </div>
      {totalSaving > 0 && (
        <>
          <div className="flex justify-between mb-0.5" style={{ fontSize: '10px' }}>
            <span>Deal saving</span>
            <span>-£{totalSaving.toFixed(2)}</span>
          </div>
          <div className="flex justify-between mb-0.5" style={{ fontSize: '10px' }}>
            <span>Items total</span>
            <span>£{(itemsValue - totalSaving).toFixed(2)}</span>
          </div>
        </>
      )}
      {charges.discount > 0 && (
        <div className="flex justify-between mb-0.5">
          <span>Discount</span>
          <span>-£{charges.discount.toFixed(2)}</span>
        </div>
      )}
      <div className="flex justify-between mb-1">
        <span>{isPickup ? 'Collection' : 'Delivery'}</span>
        <span>{isPickup ? 'FREE' : `£${charges.delivery.toFixed(2)}`}</span>
      </div>
      <div className="flex justify-between font-black text-sm border-t border-black pt-1 mt-1">
        <span>TOTAL</span>
        <span>£{order.total_amount.toFixed(2)}</span>
      </div>
      <VatReceiptLines vat={shownVat} grossPence={Math.round(order.total_amount * 100)} />

      {isPickup ? (
        <>
          <div className="border-t-2 border-black mt-3 pt-2 text-center">
            <p className="font-black text-base tracking-widest uppercase mb-2">*** COLLECTION ***</p>
            {order.customer_name && (
              <p className="font-black text-sm leading-snug">{order.customer_name}</p>
            )}
            {order.customer_phone && (
              <p className="font-black text-sm leading-snug">{order.customer_phone}</p>
            )}
            {order.customer_notes && (
              <p className="font-bold text-xs mt-1 border border-black px-1 py-0.5 uppercase tracking-wide">
                NOTE: {order.customer_notes}
              </p>
            )}
          </div>
          <div className="border-t border-dashed border-black mt-3 mb-2" />
        </>
      ) : order.delivery_address ? (
        <>
          <div className="border-t border-black mt-3 pt-2">
            <p className="text-center font-black text-xs tracking-widest uppercase mb-2">
              --- DELIVERY DETAILS ---
            </p>
            {order.customer_name && (
              <p className="font-black text-sm leading-snug">{order.customer_name}</p>
            )}
            {order.customer_phone && (
              <p className="font-black text-sm leading-snug">{order.customer_phone}</p>
            )}
            <p className="font-black text-sm leading-snug mt-1">{order.delivery_address}</p>
            {order.delivery_postcode && (
              <p className="font-black text-base tracking-widest uppercase mt-1">
                {order.delivery_postcode}
              </p>
            )}
            {order.customer_notes && (
              <p className="font-bold text-xs mt-1 border border-black px-1 py-0.5 uppercase tracking-wide">
                NOTE: {order.customer_notes}
              </p>
            )}
          </div>
          <div className="border-t border-dashed border-black mt-3 mb-2" />
        </>
      ) : (
        <div className="border-t border-dashed border-black my-3" />
      )}
      <div className="text-center">
        <p className="font-bold">Thank you for your order!</p>
        <p className="mt-1 text-gray-500">We hope to see you again soon.</p>
      </div>
    </div>
  )
}
