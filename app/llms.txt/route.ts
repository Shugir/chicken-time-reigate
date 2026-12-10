import { getMarketingSettings, getStoreBasics } from '@/lib/marketing-settings-server'
import { getSiteUrl } from '@/lib/seo/site-config'
import { buildLlmsTxt } from '@/lib/seo/llms-txt'
import { loadLlmsInput } from '@/lib/seo/llms-txt-server'

export const dynamic = 'force-dynamic'

/** Served at /llms.txt: a markdown guide for AI assistants. 404 while switched off. */
export async function GET() {
  const settings = await getMarketingSettings()
  if (!settings.llms_txt_enabled) {
    return new Response('Not found\n', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8' } })
  }
  const store = await getStoreBasics()
  const { input } = await loadLlmsInput(settings, store, getSiteUrl())
  return new Response(buildLlmsTxt(input), {
    headers: {
      'Content-Type': 'text/markdown; charset=utf-8',
      'Cache-Control': 'public, max-age=0, s-maxage=300, stale-while-revalidate=600',
    },
  })
}
