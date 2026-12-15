'use client'

import { useState } from 'react'

export const PREVIEW_TABS = [
  { id: 'whatsapp', label: 'WhatsApp' },
  { id: 'facebook', label: 'Facebook' },
  { id: 'x',        label: 'X' },
] as const
type PreviewTab = (typeof PREVIEW_TABS)[number]['id']

/**
 * Live link-card preview. The <img> is keyed by its URL so a new picture always
 * mounts fresh: no stale frame from the previous deal, upload or generation.
 */
export function CampaignShareCard({ image, title, description, link }: {
  image: string | null; title: string; description: string; link: string
}) {
  const [tab, setTab] = useState<PreviewTab>('whatsapp')
  const picture = image ? (
    // eslint-disable-next-line @next/next/no-img-element -- arbitrary storage hosts; next/image would need each allow-listed
    <img key={image} src={image} alt="" data-testid="share-image" className="block aspect-[1.91/1] w-full object-cover bg-zinc-800" />
  ) : (
    <div className="flex aspect-[1.91/1] w-full items-center justify-center bg-zinc-800 px-4 text-center text-xs text-zinc-500">No image yet</div>
  )
  const safeTitle = title.trim() || 'Your share title'
  const safeDescription = description.trim() || 'Your share description'

  return (
    <div className="min-w-0 space-y-3">
      <div role="tablist" aria-label="Share preview app" className="flex gap-1 rounded-lg bg-zinc-950 p-1">
        {PREVIEW_TABS.map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}
            className={`min-h-11 flex-1 rounded-md px-3 text-sm font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-red ${tab === t.id ? 'bg-zinc-800 text-white' : 'text-zinc-400 hover:text-white'}`}>
            {t.label}
          </button>
        ))}
      </div>

      <figure aria-label={`${tab} share preview`} className="min-w-0">
        {tab === 'whatsapp' && (
          <div className="rounded-xl bg-[#0b141a] p-3">
            <div className="ml-auto max-w-[95%] overflow-hidden rounded-lg bg-[#005c4b] text-white">
              <div className="m-1 overflow-hidden rounded-md bg-[#025144]">
                {picture}
                <div className="space-y-0.5 p-2">
                  <p className="text-sm font-semibold line-clamp-2 break-words">{safeTitle}</p>
                  <p className="text-xs text-white/70 line-clamp-2 break-words">{safeDescription}</p>
                  <p className="text-xs text-white/50 break-all">{link}</p>
                </div>
              </div>
              <p className="px-2 pb-1.5 text-sm break-all text-[#53bdeb]">https://{link}</p>
            </div>
          </div>
        )}
        {tab === 'facebook' && (
          <div className="overflow-hidden rounded-xl border border-zinc-700 bg-[#242526]">
            {picture}
            <figcaption className="space-y-0.5 bg-[#3a3b3c] p-3">
              <p className="text-[11px] uppercase tracking-wide text-zinc-400 break-all">{link.split('/')[0]}</p>
              <p className="text-sm font-semibold text-white line-clamp-2 break-words">{safeTitle}</p>
              <p className="text-xs text-zinc-400 line-clamp-1 break-words">{safeDescription}</p>
            </figcaption>
          </div>
        )}
        {tab === 'x' && (
          <div className="space-y-1">
            <div className="relative overflow-hidden rounded-2xl border border-zinc-700">
              {picture}
              <span className="absolute bottom-2 left-2 max-w-[90%] truncate rounded bg-black/70 px-1.5 py-0.5 text-xs text-white">{safeTitle}</span>
            </div>
            <p className="text-xs text-zinc-500 break-all">From {link.split('/')[0]}</p>
          </div>
        )}
      </figure>
    </div>
  )
}
