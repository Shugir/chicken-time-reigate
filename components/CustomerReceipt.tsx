import {
  formatTime, formatDateMedium,
} from '@/lib/utils/format-date'
import { formatExtra, extraQty } from '@/lib/order-modifiers'
import { buildPackingView } from '@/lib/orders/packing-view'

interface ReceiptItem {
  id: string
  item_name: string | null
  quantity: number
  unit_price: number
  extras: { name: string; price: number; qty?: number; category?: string }[]
  removals: string[]
  spicy_level?: string | null
  additions?: string[] | null
  notes: string | null
  /** Set on a deal's child lines; null on standalone items and legacy orders. */
  deal_id?: string | null
  deal_instance?: number | null
}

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
  order_items?: ReceiptItem[]
  /** The deals the server matched, so the receipt can name each box and its saving. */
  applied_deals?: { deal_id: string; name: string; type: string; savings: number }[] | null
}

export function CustomerReceipt({ order }: { order: ReceiptOrder }) {
  const date = new Date(order.created_at)
  const items = order.order_items ?? []
  const subtotal = items.reduce((s, i) => s + i.unit_price * i.quantity, 0)
  const isPickup = (order.order_type ?? 'delivery') === 'pickup'
  const view = buildPackingView(items, { customerNotes: order.customer_notes })
  const appliedDeals = order.applied_deals ?? []

  const dealName = (dealId: string) =>
    appliedDeals.find((d) => d.deal_id === dealId)?.name ?? 'Deal'
  // The saving belongs to the deal, not to one box: two boxes of one deal share it, so
  // each pack shows its own share and the pack prices still add up to the subtotal.
  const packSaving = (dealId: string) => {
    const packs = view.packs.filter((p) => p.dealId === dealId)
    const total = appliedDeals.find((d) => d.deal_id === dealId)?.savings ?? 0
    return packs.length > 1 ? Math.round((total / packs.length) * 100) / 100 : total
  }
  const totalSaving = appliedDeals.reduce((s, d) => s + d.savings, 0)
  const itemsValue = subtotal + totalSaving

  return (
    <div className="receipt-print hidden print:block w-[80mm] text-black bg-white font-mono text-xs p-3">
      {isPickup && (
        <div className="text-center mb-2 border-b-2 border-black pb-2">
          <p className="font-black text-base tracking-widest uppercase">*** COLLECTION ***</p>
        </div>
      )}
      <div className="text-center mb-3">
        <p className="font-black text-sm tracking-widest uppercase">Chicken Time</p>
        <p className="font-black text-sm tracking-widest uppercase">Reigate</p>
        <p className="text-xs mt-1">01737 000 000</p>
        <p className="text-xs">chickentimesurrey.co.uk</p>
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
        {items.map((item) => (
          <div key={item.id} className="mb-2">
            <div className="flex justify-between">
              <span className="font-bold">{item.quantity}x {item.item_name ?? 'Item'}</span>
              <span className="font-bold">£{(item.unit_price * item.quantity).toFixed(2)}</span>
            </div>
            <div className="flex justify-between text-gray-500 pl-2">
              <span>@ £{item.unit_price.toFixed(2)} each</span>
            </div>
            {item.spicy_level && (
              <div className="pl-2 font-bold" style={{ fontSize: '10px' }}>
                Spicy: {item.spicy_level}
              </div>
            )}
            {(item.removals ?? []).length > 0 && (item.removals ?? []).map((r) => (
              <div key={r} className="pl-2 text-gray-500" style={{ fontSize: '10px' }}>
                - No {r}
              </div>
            ))}
            {(item.additions ?? []).map((a) => (
              <div key={a} className="pl-2 text-gray-600" style={{ fontSize: '10px' }}>
                + {a}
              </div>
            ))}
            {(item.extras ?? []).length > 0 && (item.extras ?? []).map((e) => (
              <div key={`${e.category ?? ''}-${e.name}`} className="flex justify-between pl-2 text-gray-600" style={{ fontSize: '10px' }}>
                <span>+ {formatExtra(e)}</span>
                <span>£{(e.price * extraQty(e)).toFixed(2)}</span>
              </div>
            ))}
            {item.notes && (
              <div className="pl-2 text-gray-600 italic" style={{ fontSize: '10px' }}>{item.notes}</div>
            )}
          </div>
        ))}
      </div>
      {appliedDeals.length > 0 && (
        <div className="border-t border-dashed border-black my-2 pt-2">
          <p className="font-black text-xs uppercase tracking-widest mb-1">Deal packs</p>
          {view.packs.map((pack) => (
            <div key={`${pack.dealId}#${pack.instance ?? ''}`} className="mb-2 border border-black px-1.5 py-1">
              <div className="flex justify-between font-bold text-xs">
                <span>{pack.quantity}x {dealName(pack.dealId)}</span>
                <span>£{(pack.linesValue - packSaving(pack.dealId)).toFixed(2)}</span>
              </div>
              {pack.lines.map((line) => (
                <div key={line.key} className="pl-2" style={{ fontSize: '10px' }}>
                  <span className="font-semibold">{line.quantity}x {line.name}</span>
                  {line.customisations.map((c) => (
                    <span key={c} className="block pl-1">{c}</span>
                  ))}
                  {line.notes && <span className="block pl-1 italic">{line.notes}</span>}
                </div>
              ))}
              {packSaving(pack.dealId) > 0 && (
                <div className="flex justify-between font-bold" style={{ fontSize: '10px' }}>
                  <span>Deal saving</span>
                  <span>-£{packSaving(pack.dealId).toFixed(2)}</span>
                </div>
              )}
            </div>
          ))}
          {view.individuals.lines.length > 0 && (
            <div className="mb-2">
              <p className="font-black text-xs uppercase tracking-widest">Individual items</p>
              {view.individuals.lines.map((line) => (
                <div key={line.key} className="flex justify-between pl-1" style={{ fontSize: '10px' }}>
                  <span>{line.quantity}x {line.name}</span>
                  <span>£{line.lineTotal.toFixed(2)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
      <div className="border-t border-dashed border-black my-2" />
      <div className="flex justify-between mb-0.5">
        <span>Subtotal</span>
        <span>£{subtotal.toFixed(2)}</span>
      </div>
      {totalSaving > 0 && (
        <>
          <div className="flex justify-between mb-0.5" style={{ fontSize: '10px' }}>
            <span>Items value</span>
            <span>£{itemsValue.toFixed(2)}</span>
          </div>
          <div className="flex justify-between mb-0.5 font-bold" style={{ fontSize: '10px' }}>
            <span>Deal saving</span>
            <span>-£{totalSaving.toFixed(2)}</span>
          </div>
        </>
      )}
      <div className="flex justify-between mb-1">
        <span>{isPickup ? 'Collection' : 'Delivery'}</span>
        <span>{isPickup ? 'FREE' : `£${(order.total_amount - subtotal).toFixed(2)}`}</span>
      </div>
      <div className="flex justify-between font-black text-sm border-t border-black pt-1 mt-1">
        <span>TOTAL</span>
        <span>£{order.total_amount.toFixed(2)}</span>
      </div>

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
        <p className="mt-2 text-gray-400">VAT Reg: GB 000 0000 00</p>
      </div>
    </div>
  )
}
