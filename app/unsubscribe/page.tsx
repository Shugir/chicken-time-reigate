import type { Metadata } from 'next'
import Image from 'next/image'
import Link from 'next/link'
import { brandLogo, customBrandLogo } from '@/lib/brand-logo'
import { getStoreBasics } from '@/lib/marketing-settings-server'
import { readUnsubscribeToken } from '@/lib/marketing/unsubscribe-token'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Unsubscribe | Chicken Time Reigate',
  robots: { index: false, follow: false },
  // The address holds the signed link: do not pass it on to other sites.
  referrer: 'no-referrer',
}

const SETTINGS = '/account?tab=account'
const settingsLink = <Link href={SETTINGS} className="font-semibold text-white underline underline-offset-4">your account settings</Link>

/**
 * Asks before unsubscribing, and shows the result. Opening it changes nothing, because mail
 * scanners open every link in an email; only the button's POST to /api/unsubscribe does.
 */
export default async function UnsubscribePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [{ token, status }, basics] = await Promise.all([searchParams, getStoreBasics()])
  const link = readUnsubscribeToken(token)
  const logo = customBrandLogo(basics.logo_url)
  const view = status === 'done' ? 'done' : link.ok ? 'ask' : status === 'expired' || link.reason === 'expired' ? 'expired' : 'invalid'

  return (
    <div className="flex min-h-dvh items-center justify-center bg-[#0f0d0d] px-4 py-10 text-white">
      <div className="w-full max-w-md">
        <Image src={brandLogo(logo)} alt="Chicken Time Reigate" unoptimized={!!logo} width={700} height={150} className="mx-auto h-14 w-auto" priority />
        <div className="mt-8 rounded-2xl border border-white/10 bg-[#171515] p-6 text-center sm:p-8">
          <h1 className="font-heading text-2xl font-black">
            {{ ask: 'Stop voucher emails?', done: 'You are unsubscribed', expired: 'This link has expired', invalid: 'This link does not work' }[view]}
          </h1>
          <div className="mt-3 text-sm leading-relaxed text-zinc-300">
            {view === 'ask' && <p>We will stop emailing you voucher codes and savings booklets. Vouchers already in your account stay there, and you will still get emails about your orders.</p>}
            {view === 'done' && <p>We will not send you any more voucher emails. Changed your mind? Turn them back on in {settingsLink}.</p>}
            {view === 'expired' && <p>Use the link in a more recent email, or sign in and turn voucher emails off in {settingsLink}.</p>}
            {view === 'invalid' && <p>It may have been cut short. Open it from the email again, or sign in and turn voucher emails off in {settingsLink}.</p>}
          </div>
          {view === 'ask' && (
            <form action="/api/unsubscribe" method="post" className="mt-6">
              {status === 'error' && <p role="alert" className="mb-4 rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">That did not work. Please try again.</p>}
              <input type="hidden" name="from" value="page" />
              <input type="hidden" name="token" value={String(token)} />
              <button type="submit" className="min-h-12 w-full rounded-xl bg-brand-red px-5 text-sm font-bold text-white transition-colors hover:bg-red-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#171515]">
                Unsubscribe from voucher emails
              </button>
            </form>
          )}
        </div>
        <p className="mt-6 text-center text-sm"><Link href="/" className="inline-flex min-h-11 items-center text-zinc-400 hover:text-white">Go to Chicken Time</Link></p>
      </div>
    </div>
  )
}
