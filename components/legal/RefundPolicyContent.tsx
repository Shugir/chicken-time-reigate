import Link from 'next/link'

export interface RefundPolicyContact {
  storeName: string
  address:   string | null
  phone:     string | null
  email:     string | null
}

const link = 'text-brand-red font-semibold hover:underline'
const h2 = 'font-heading font-bold text-xl text-brand-dark mb-3'

/** How to reach the shop, from store settings; a blank detail is left out, never faked. */
function ContactLine({ phone, email }: Pick<RefundPolicyContact, 'phone' | 'email'>) {
  return (
    <>
      {phone && <>Call <a href={`tel:${phone.replace(/\s/g, '')}`} className={link}>{phone}</a>{email ? ' or email ' : '. '}</>}
      {email && <>{phone ? '' : 'Email '}<a href={`mailto:${email}`} className={link}>{email}</a>. </>}
      {!phone && !email && <>Use our <Link href="/contact" className={link}>contact page</Link>. </>}
    </>
  )
}

/**
 * Returns, cancellations and refunds for a hot-food takeaway. The wording follows
 * what the shop actually does: a rejected order's card hold is cancelled (or the
 * payment refunded in full if it was already taken), and staff issue refunds
 * through Stripe back to the original card.
 */
export function RefundPolicyContent({ storeName, address, phone, email }: RefundPolicyContact) {
  return (
    <div className="min-h-screen bg-white">
      <div className="mx-auto max-w-3xl px-4 py-16 sm:px-6">
        <h1 className="font-heading font-black text-3xl sm:text-4xl text-brand-dark mb-2">Returns &amp; Refund Policy</h1>
        <p className="text-sm text-gray-500 mb-10">
          Returns, cancellations and refunds for orders from {storeName}. Last updated December 2026.
        </p>

        <div className="space-y-10 text-[15px] leading-relaxed text-gray-700">
          <section>
            <h2 className={h2}>No returns on fresh food</h2>
            <p>
              Everything we sell is hot food prepared to order, or perishable. Under the Consumer Contracts
              (Information, Cancellation and Additional Charges) Regulations 2013, food that is made for you or
              that spoils quickly is exempt from the 14-day cancellation period. We therefore cannot accept
              returns or exchanges once an order has been prepared, collected or delivered.
            </p>
            <p className="mt-3">
              This does not affect your statutory rights. If something is wrong with your order, we will put it
              right as described below.
            </p>
          </section>

          <section>
            <h2 className={h2}>Cancellations</h2>
            <p>
              An order can only be cancelled before our kitchen accepts it and starts preparing it. To cancel,
              contact us straight away: <ContactLine phone={phone} email={email} />
              Once the kitchen has started, the order cannot be cancelled.
            </p>
            <p className="mt-3">
              If we cannot accept your order, we cancel it and you are not charged: any authorisation hold on your
              card is released automatically, or, if the payment had already been taken, it is refunded in full.
            </p>
          </section>

          <section>
            <h2 className={h2}>Missing, wrong or damaged items</h2>
            <p>
              If an item is missing, incorrect, or arrives in an unsatisfactory condition, please contact us
              promptly on the day of your delivery or collection, with your order reference number.{' '}
              <ContactLine phone={phone} email={email} />
              We may ask for a photo to help us look into it. Depending on what happened, we will replace the
              item or refund it in full or in part.
            </p>
            {address && (
              <p className="mt-3">
                Collection orders can also be raised in person at {storeName}, {address}.
              </p>
            )}
          </section>

          <section>
            <h2 className={h2}>How refunds are paid</h2>
            <p>
              Approved refunds, full or partial, are paid back to the card you paid with, through our payment
              provider Stripe. We cannot refund to a different card or in cash. A refund typically appears on your
              statement within 5 to 10 working days, depending on your bank.
            </p>
          </section>

          <section>
            <h2 className={h2}>Contact</h2>
            <address className="not-italic space-y-1">
              <p className="font-semibold text-brand-dark">{storeName}</p>
              {address && <p>{address}</p>}
              {phone && <p>Phone <a href={`tel:${phone.replace(/\s/g, '')}`} className={link}>{phone}</a></p>}
              {email && <p>Email <a href={`mailto:${email}`} className={link}>{email}</a></p>}
              <p>Or use the <Link href="/contact" className={link}>contact page</Link>.</p>
            </address>
          </section>
        </div>

        <div className="mt-14">
          <Link href="/" className="text-brand-red font-bold text-sm hover:underline">← Back to home</Link>
        </div>
      </div>
    </div>
  )
}
