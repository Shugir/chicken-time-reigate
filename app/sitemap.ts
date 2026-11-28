import type { MetadataRoute } from 'next'
import { getDealTree } from '@/lib/deal-tree-server'
import { getSiteUrl } from '@/lib/seo/site-config'
import { buildSitemapEntries } from '@/lib/seo/sitemap'

export const dynamic = 'force-dynamic'

/**
 * Served at /sitemap.xml. Deal routes come from the live tree, so activating
 * or retiring a deal changes the sitemap with no manual edit.
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const sections = await getDealTree()

  return buildSitemapEntries({
    siteUrl: getSiteUrl(),
    sections: sections as never,
    now: new Date(),
  })
}
