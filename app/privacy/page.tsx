import type { Metadata } from 'next'
import Link from 'next/link'
import { loadSeoContext, pageMetadata } from '@/lib/seo/page-seo'
import { COMPANY_DISCLOSURE } from '@/lib/company'

export async function generateMetadata(): Promise<Metadata> {
  const context = await loadSeoContext()
  return pageMetadata(
    {
      path: '/privacy',
      title: 'Privacy Policy',
      description:
        'How New Chicken Time collects, uses and protects your personal data when you order online or create an account.',
      image: context.settings.default_og_image_url,
    },
    context,
  )
}

/**
 * Privacy policy.
 *
 * Written from what the application actually does: order and delivery details
 * to fulfil an order, an account for loyalty points, email for receipts. Wording
 * is deliberately concrete rather than generic because a policy that describes
 * systems the site does not run is worse than a short accurate one.
 */
export default async function PrivacyPage() {
  const context = await loadSeoContext()
  const { email, phone } = context.settings

  return (
    <div className="min-h-screen bg-white">
      <div className="mx-auto max-w-3xl px-4 py-16 sm:px-6">
        <h1 className="font-heading font-black text-4xl text-brand-dark mb-2">Privacy Policy</h1>
        <p className="text-sm text-gray-500 mb-10">
          How we handle your personal information. Last updated December 2026.
        </p>

        <div className="space-y-10 text-[15px] leading-relaxed text-gray-700">
          <section>
            <h2 className="font-heading font-bold text-xl text-brand-dark mb-3">Who we are</h2>
            <p>
              New Chicken Time operates this website and takes orders for delivery and collection
              in Reigate{context.settings.street_address ? ` from ${context.settings.street_address}` : ''}.
              We are the controller of the personal data described here.
            </p>
            <p className="mt-3">{COMPANY_DISCLOSURE}</p>
          </section>

          <section>
            <h2 className="font-heading font-bold text-xl text-brand-dark mb-3">What we collect</h2>
            <ul className="list-disc pl-5 space-y-2">
              <li>
                <strong>Order details:</strong> your name, delivery address, phone number, email
                address, what you ordered, and any notes you add for the kitchen or driver.
              </li>
              <li>
                <strong>Account details:</strong> if you create an account, your email address and
                login credentials, plus the loyalty points and rewards attached to it.
              </li>
              <li>
                <strong>Payment details:</strong> handled by our payment provider. We receive
                confirmation that a payment succeeded and the amount. We do not store your full card
                number.
              </li>
              <li>
                <strong>Technical data:</strong> anonymous daily counts of visits to our pages, made
                without cookies and without keeping your network address. Other analytics run only if
                enabled, and only after you accept cookies. See the <Link href="/cookies" className="text-brand-red font-semibold hover:underline">cookie policy</Link>.
              </li>
            </ul>
          </section>

          <section>
            <h2 className="font-heading font-bold text-xl text-brand-dark mb-3">Why we use it</h2>
            <ul className="list-disc pl-5 space-y-2">
              <li>To prepare, package and deliver or hand over your order.</li>
              <li>To contact you about an order, for example if we are short of an item.</li>
              <li>To operate loyalty points, rewards and your order history.</li>
              <li>To meet food-safety, tax and accounting obligations.</li>
              <li>
                To email you voucher codes and savings booklets, only if you have agreed to it. You can
                stop at any time with the unsubscribe link in those emails or from your account page.
              </li>
              <li>To send new customers one welcome voucher by email after they create an account.</li>
              <li>
                To improve the menu and site, using anonymous visit counts and, only where you have
                consented, analytics.
              </li>
            </ul>
            <p className="mt-3">
              Our legal bases are performance of a contract (fulfilling your order), legal
              obligation (records we must keep), our legitimate interest in knowing how many people use the site
              (anonymous visit counts), and consent (voucher emails you opted in to,
              and optional analytics).
            </p>
          </section>

          <section>
            <h2 className="font-heading font-bold text-xl text-brand-dark mb-3">Who we share it with</h2>
            <p>
              Our payment provider, our email provider for order receipts and voucher emails, our hosting provider, and
              the delivery driver assigned to your order. We do not sell your personal data.
            </p>
          </section>

          <section>
            <h2 className="font-heading font-bold text-xl text-brand-dark mb-3">How long we keep it</h2>
            <p>
              Order records are kept for as long as tax and accounting rules require. Account data is
              kept until you close your account or ask us to delete it, whichever comes first. You can
              close your account from the account page.
            </p>
          </section>

          <section>
            <h2 className="font-heading font-bold text-xl text-brand-dark mb-3">Your rights</h2>
            <p>
              You can ask for a copy of your data, ask us to correct or delete it, or object to
              certain processing. If you have an account you can also update your details yourself.
              To make a request, contact us using the details below. If you are unhappy with our
              response you can complain to the Information Commissioner&apos;s Office.
            </p>
          </section>

          <section>
            <h2 className="font-heading font-bold text-xl text-brand-dark mb-3">Contact</h2>
            <p>
              {email && <>Email <a href={`mailto:${email}`} className="text-brand-red font-semibold hover:underline">{email}</a>. </>}
              {phone && <>Phone <a href={`tel:${phone.replace(/\s/g, '')}`} className="text-brand-red font-semibold hover:underline">{phone}</a>. </>}
              Or use the <Link href="/contact" className="text-brand-red font-semibold hover:underline">contact page</Link>.
            </p>
          </section>
        </div>

        <div className="mt-14 pt-8 border-t border-gray-100">
          <Link href="/" className="text-brand-red font-bold text-sm hover:underline">
            Back to home
          </Link>
        </div>
      </div>
    </div>
  )
}
