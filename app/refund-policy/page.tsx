import type { Metadata } from 'next'
import { RefundPolicyContent } from '@/components/legal/RefundPolicyContent'
import { resolveBusinessIdentity } from '@/lib/marketing-settings-server'
import { fullAddress } from '@/lib/seo/llms-txt-server'
import { loadSeoContext, pageMetadata, SITE_NAME } from '@/lib/seo/page-seo'

export const dynamic = 'force-dynamic'

export async function generateMetadata(): Promise<Metadata> {
  const context = await loadSeoContext()
  return pageMetadata(
    {
      path: '/refund-policy',
      title: 'Returns & Refund Policy',
      description:
        'Returns, cancellations and refunds for Chicken Time Reigate orders: no returns on fresh food, what to do about missing or wrong items, and how refunds are paid.',
      image: context.settings.default_og_image_url,
    },
    context,
  )
}

/** Contact details come from Store Settings (Marketing overrides first), the same as the footer and JSON-LD. */
export default async function RefundPolicyPage() {
  const { settings, store } = await loadSeoContext()
  const identity = resolveBusinessIdentity(settings, store)
  return (
    <RefundPolicyContent
      storeName={SITE_NAME}
      address={fullAddress(settings, store)}
      phone={identity.phone?.trim() || null}
      email={identity.email?.trim() || null}
    />
  )
}
