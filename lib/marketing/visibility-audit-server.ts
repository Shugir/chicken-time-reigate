/**
 * Gathers live inputs for the visibility audit by running the same builders
 * that serve /robots.txt, /sitemap.xml and /llms.txt, plus read-only queries.
 */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { getMarketingSettings, getStoreBasics, resolveBusinessIdentity } from '@/lib/marketing-settings-server'
import { getDealTree } from '@/lib/deal-tree-server'
import { getSiteUrl } from '@/lib/seo/site-config'
import { buildRobots } from '@/lib/seo/robots'
import { buildSitemapEntries } from '@/lib/seo/sitemap'
import { buildLlmsTxt } from '@/lib/seo/llms-txt'
import { fullAddress, loadLlmsInput } from '@/lib/seo/llms-txt-server'
import { runVisibilityAudit, type AuditResult } from './visibility-audit'

async function getMaintenanceMode(): Promise<boolean> {
  const { data } = await supabaseAdmin.from('store_settings').select('maintenance_mode').eq('id', 1).maybeSingle()
  return data?.maintenance_mode === true
}

export async function collectVisibilityAudit(): Promise<AuditResult> {
  const siteUrl = getSiteUrl()
  const [settings, store, maintenanceMode, sections] = await Promise.all([
    getMarketingSettings(),
    getStoreBasics(),
    getMaintenanceMode().catch(() => false),
    getDealTree().catch(() => []),
  ])
  const llms = await loadLlmsInput(settings, store, siteUrl)
  const identity = resolveBusinessIdentity(settings, store)

  return runVisibilityAudit({
    siteUrl,
    maintenanceMode,
    settings,
    address: fullAddress(settings, store),
    phone: identity.phone,
    hours: identity.hours,
    robots: buildRobots({
      siteUrl,
      extraDisallow: settings.robots_extra_disallow,
      allowAiSearch: settings.allow_ai_search_bots,
      allowAiTraining: settings.allow_ai_training_bots,
    }),
    sitemapUrls: buildSitemapEntries({ siteUrl, sections: sections as never, now: new Date() }).map((e) => e.url),
    llmsTxt: settings.llms_txt_enabled ? buildLlmsTxt(llms.input) : null,
    menuItemCount: llms.menuItemCount,
    publishedFaqCount: llms.publishedFaqCount,
  })
}
