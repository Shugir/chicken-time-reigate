import type { Metadata } from 'next'
import { cache } from 'react'
import { notFound } from 'next/navigation'
import { getCampaignBySlug, getDealImage } from '@/lib/marketing/campaigns-server'
import { campaignMetadata } from '@/lib/marketing/campaign-metadata'
import { campaignLandingPath } from '@/lib/marketing/campaigns'
import { loadSeoContext } from '@/lib/seo/page-seo'
import { CampaignLanding } from '@/components/marketing/CampaignLanding'

export const dynamic = 'force-dynamic'

type Props = { params: Promise<{ slug: string }> }

// One read per request, shared by the metadata and the page.
const loadCampaign = cache(async (slug: string) => {
  const campaign = await getCampaignBySlug(slug)
  if (!campaign) return null
  const dealImage = campaign.image_url ? null : await getDealImage(campaign.deal_id)
  return { campaign, dealImage }
})

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params
  const [found, context] = await Promise.all([loadCampaign(slug), loadSeoContext()])
  if (!found) notFound()
  return campaignMetadata(found.campaign, {
    siteUrl: context.siteUrl,
    dealImage: found.dealImage,
    siteImage: context.settings.default_og_image_url,
  })
}

/**
 * Campaign share page. Always a 200 HTML card (never a server redirect) so WhatsApp,
 * Facebook and X read the og: tags; people are sent on to the tagged page by the client.
 */
export default async function CampaignPage({ params }: Props) {
  const { slug } = await params
  const found = await loadCampaign(slug)
  if (!found) notFound()
  const { campaign, dealImage } = found
  return (
    <CampaignLanding
      title={campaign.og_title}
      description={campaign.og_description}
      image={campaign.image_url || dealImage}
      href={campaignLandingPath(campaign)}
    />
  )
}
