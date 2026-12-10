import type { Metadata } from 'next'
import Link from 'next/link'
import { loadSeoContext, pageMetadata } from '@/lib/seo/page-seo'
import { isAnalyticsEnabled } from '@/lib/seo/analytics'

export async function generateMetadata(): Promise<Metadata> {
  const context = await loadSeoContext()
  return pageMetadata(
    {
      path: '/cookies',
      title: 'Cookie Policy',
      description:
        'The cookies Chicken Time Reigate uses, what each one does, and how to accept or decline optional analytics cookies.',
      image: context.settings.default_og_image_url,
    },
    context,
  )
}

interface NecessaryCookie {
  name:     string
  purpose:  string
  lifetime: string
}

const NECESSARY: NecessaryCookie[] = [
  { name: 'sb-*', purpose: 'Keeps you signed in, if you have an account.', lifetime: 'Session to 1 year' },
  { name: 'cart (local storage)', purpose: 'Remembers the items in your basket between page loads.', lifetime: 'Until cleared' },
  { name: 'theme (local storage)', purpose: 'Remembers your light or dark preference.', lifetime: 'Until cleared' },
  { name: 'ct-consent-v1 (local storage)', purpose: 'Remembers whether you accepted or declined analytics.', lifetime: 'Until cleared' },
]

/**
 * Cookie policy.
 *
 * The optional-analytics section renders from the live settings, so the page
 * describes what is actually running rather than hypothetical tracking.
 */
export default async function CookiesPage() {
  const context = await loadSeoContext()
  const analyticsOn = isAnalyticsEnabled({
    ga4_measurement_id: context.settings.ga4_measurement_id,
    gtm_container_id:   context.settings.gtm_container_id,
    meta_pixel_id:      context.settings.meta_pixel_id,
    tiktok_pixel_id:    context.settings.tiktok_pixel_id,
  })

  return (
    <div className="min-h-screen bg-white">
      <div className="mx-auto max-w-3xl px-4 py-16 sm:px-6">
        <h1 className="font-heading font-black text-4xl text-brand-dark mb-2">Cookie Policy</h1>
        <p className="text-sm text-gray-500 mb-10">
          What is stored on your device when you use this site. Last updated November 2026.
        </p>

        <div className="space-y-10 text-[15px] leading-relaxed text-gray-700">
          <section>
            <h2 className="font-heading font-bold text-xl text-brand-dark mb-3">Strictly necessary</h2>
            <p className="mb-3">
              These keep the site working. They cannot be switched off because the site would stop
              behaving correctly without them.
            </p>
            <div className="overflow-x-auto">
              <table className="w-full text-sm border border-gray-100 rounded-xl overflow-hidden">
                <caption className="sr-only">Strictly necessary cookies and storage</caption>
                <thead className="bg-gray-50 text-left">
                  <tr>
                    <th scope="col" className="px-4 py-3 font-bold text-brand-dark">Name</th>
                    <th scope="col" className="px-4 py-3 font-bold text-brand-dark">Purpose</th>
                    <th scope="col" className="px-4 py-3 font-bold text-brand-dark">Lifetime</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {NECESSARY.map((row) => (
                    <tr key={row.name}>
                      <td className="px-4 py-3 font-mono text-xs">{row.name}</td>
                      <td className="px-4 py-3">{row.purpose}</td>
                      <td className="px-4 py-3">{row.lifetime}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section>
            <h2 className="font-heading font-bold text-xl text-brand-dark mb-3">Optional analytics</h2>
            {analyticsOn ? (
              <p>
                We use analytics to understand how the site is used so we can improve it. These
                cookies load only after you press Accept All in the cookie banner. You can withdraw
                consent at any time by clearing this site&apos;s data in your browser settings.
              </p>
            ) : (
              <p>
                <strong>We are not currently running any analytics or advertising cookies.</strong>{' '}
                No tracking script is loaded while this is the case, and no consent banner is shown.
                If analytics is enabled in future, this page and the banner will reflect it.
              </p>
            )}
          </section>

          <section>
            <h2 className="font-heading font-bold text-xl text-brand-dark mb-3">Managing cookies</h2>
            <p>
              Every browser lets you block or delete cookies and site data. Doing so may sign you out
              and empty your basket. To withdraw analytics consent, clear this site&apos;s storage; the
              banner will ask again on your next visit.
            </p>
          </section>

          <section>
            <h2 className="font-heading font-bold text-xl text-brand-dark mb-3">More information</h2>
            <p>
              How we handle personal data is covered in our{' '}
              <Link href="/privacy" className="text-brand-red font-semibold hover:underline">privacy policy</Link>.
              Questions can go to our <Link href="/contact" className="text-brand-red font-semibold hover:underline">contact page</Link>.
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
