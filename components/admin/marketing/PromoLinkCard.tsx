'use client'

import { useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import { Copy, Download, QrCode } from 'lucide-react'
import { SOCIAL_PLATFORMS } from '@/lib/marketing-settings'
import {
  buildCampaignUrl, CAMPAIGN_DESTINATIONS, CAMPAIGN_PLATFORMS, dealPath, qrPngDataUrl, qrSvg,
  slugCampaign, starterCaption, type CampaignPlatform,
} from '@/lib/marketing/campaign'
import type { DealOption } from '@/lib/marketing-settings-server'
import { Field, Section, inputClass } from '@/components/admin/settings/settings-ui'

export const secondaryButton =
  'inline-flex min-h-11 items-center justify-center gap-2 px-4 rounded-lg border border-zinc-700 text-sm font-semibold text-zinc-200 hover:bg-zinc-800 transition-colors disabled:opacity-50 disabled:cursor-not-allowed focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-red'

export const platformLabel = (p: CampaignPlatform) => (p === 'whatsapp' ? 'WhatsApp' : SOCIAL_PLATFORMS[p].label)

/** Copies with toast feedback; an insecure context or denied permission only shows an error. */
export async function copyText(text: string, what: string) {
  try {
    await navigator.clipboard.writeText(text)
    toast.success(`${what} copied`)
  } catch {
    toast.error(`Couldn't copy the ${what.toLowerCase()}. Select it and copy manually.`)
  }
}

function download(href: string, filename: string) {
  const a = document.createElement('a')
  a.href = href
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
}

/** Tagged promo link, QR downloads and a starter caption. Nothing here is saved. */
export function PromoLinkCard({ deals }: { deals: DealOption[] }) {
  const destinations = useMemo(() => [
    ...CAMPAIGN_DESTINATIONS.map((d) => ({ label: d.label, path: d.path as string, caption: d.caption as string, deal: false })),
    ...deals.flatMap((d) => {
      const path = dealPath(d.id)
      return path ? [{ label: d.name, path, caption: d.name, deal: true }] : []
    }),
  ], [deals])

  const [path, setPath] = useState<string>(destinations[0].path)
  const [platform, setPlatform] = useState<CampaignPlatform>('instagram')
  const [campaign, setCampaign] = useState('')

  const destination = destinations.find((d) => d.path === path) ?? destinations[0]
  let url: string | null = null
  try {
    url = buildCampaignUrl({ path: destination.path, platform, campaign })
  } catch {
    url = null
  }
  const caption = url ? starterCaption({ platform, destinationLabel: destination.caption, url }) : ''
  const fileBase = `chicken-time-${platform}-${slugCampaign(campaign)}-qr`

  async function downloadSvg() {
    if (!url) return
    try {
      const href = URL.createObjectURL(new Blob([await qrSvg(url)], { type: 'image/svg+xml' }))
      download(href, `${fileBase}.svg`)
      setTimeout(() => URL.revokeObjectURL(href), 1000)
    } catch {
      toast.error('Could not create the QR code')
    }
  }

  async function downloadPng() {
    if (!url) return
    try {
      download(await qrPngDataUrl(url), `${fileBase}.png`)
    } catch {
      toast.error('Could not create the QR code')
    }
  }

  return (
    <Section id="promo" icon={QrCode} title="Promo link & QR"
      description="Build a tracked link for a post, story or flyer. GA4 reports visits by platform and campaign.">
      <div className="grid gap-5 sm:grid-cols-2">
        <Field id="promo-destination" label="Link goes to">
          <select id="promo-destination" className={inputClass} value={destination.path} onChange={(e) => setPath(e.target.value)}>
            <optgroup label="Pages">
              {destinations.filter((d) => !d.deal).map((d) => <option key={d.path} value={d.path}>{d.label}</option>)}
            </optgroup>
            {destinations.some((d) => d.deal) && (
              <optgroup label="Active deals">
                {destinations.filter((d) => d.deal).map((d) => <option key={d.path} value={d.path}>{d.label}</option>)}
              </optgroup>
            )}
          </select>
        </Field>
        <Field id="promo-platform" label="Posting on">
          <select id="promo-platform" className={inputClass} value={platform} onChange={(e) => setPlatform(e.target.value as CampaignPlatform)}>
            {CAMPAIGN_PLATFORMS.map((p) => <option key={p} value={p}>{platformLabel(p)}</option>)}
          </select>
        </Field>
      </div>

      <Field id="promo-campaign" label="Campaign name" hint={`Shown in reports as “${slugCampaign(campaign)}”.`}>
        <input id="promo-campaign" className={inputClass} value={campaign} maxLength={80}
          onChange={(e) => setCampaign(e.target.value)} placeholder="Friday wings offer" aria-describedby="promo-campaign-hint" />
      </Field>

      <Field id="promo-url" label="Your link">
        <input id="promo-url" className={`${inputClass} text-zinc-300`} value={url ?? ''} readOnly
          onFocus={(e) => e.currentTarget.select()} />
      </Field>
      <div className="grid grid-cols-1 gap-2 sm:flex sm:flex-wrap">
        <button type="button" className={secondaryButton} disabled={!url} onClick={() => url && copyText(url, 'Link')}>
          <Copy className="w-4 h-4" aria-hidden="true" /> Copy link
        </button>
        <button type="button" className={secondaryButton} disabled={!url} onClick={downloadSvg}>
          <Download className="w-4 h-4" aria-hidden="true" /> Download QR (SVG)
        </button>
        <button type="button" className={secondaryButton} disabled={!url} onClick={downloadPng}>
          <Download className="w-4 h-4" aria-hidden="true" /> Download QR (PNG)
        </button>
      </div>

      <Field id="promo-caption" label="Starter caption" hint="Edit it in the app you post from.">
        <textarea id="promo-caption" rows={4} readOnly value={caption} aria-describedby="promo-caption-hint"
          className={`${inputClass} text-zinc-300 resize-y`} />
      </Field>
      <div>
        <button type="button" className={`${secondaryButton} w-full sm:w-auto`} disabled={!caption} onClick={() => copyText(caption, 'Caption')}>
          <Copy className="w-4 h-4" aria-hidden="true" /> Copy caption
        </button>
      </div>
    </Section>
  )
}
