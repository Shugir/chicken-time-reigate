import type { MetadataRoute } from 'next'
import { getMarketingSettings } from '@/lib/marketing-settings-server'
import { getSiteUrl } from '@/lib/seo/site-config'
import { buildRobots } from '@/lib/seo/robots'

export const dynamic = 'force-dynamic'

/** Served at /robots.txt. Extra rules and the AI crawler switches come from marketing_settings. */
export default async function robots(): Promise<MetadataRoute.Robots> {
  const settings = await getMarketingSettings()
  return buildRobots({
    siteUrl: getSiteUrl(),
    extraDisallow: settings.robots_extra_disallow,
    allowAiSearch: settings.allow_ai_search_bots,
    allowAiTraining: settings.allow_ai_training_bots,
  })
}
