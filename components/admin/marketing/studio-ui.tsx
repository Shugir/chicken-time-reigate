'use client'

import toast from 'react-hot-toast'
import { SOCIAL_PLATFORMS } from '@/lib/marketing-settings'
import { qrPngDataUrl, qrSvg, type CampaignPlatform } from '@/lib/marketing/campaign'

export const secondaryButton =
  'inline-flex min-h-11 items-center justify-center gap-2 px-4 rounded-lg border border-zinc-700 text-sm font-semibold text-zinc-200 hover:bg-zinc-800 transition-colors disabled:opacity-50 disabled:cursor-not-allowed focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-red'

export const primaryButton =
  'inline-flex min-h-11 items-center justify-center gap-2 px-4 rounded-lg bg-brand-red text-sm font-semibold text-white hover:bg-red-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-red'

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

export function downloadHref(href: string, filename: string) {
  const a = document.createElement('a')
  a.href = href
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
}

export async function downloadQr(url: string, fileBase: string, kind: 'png' | 'svg') {
  try {
    if (kind === 'png') return downloadHref(await qrPngDataUrl(url), `${fileBase}-qr.png`)
    const href = URL.createObjectURL(new Blob([await qrSvg(url)], { type: 'image/svg+xml' }))
    downloadHref(href, `${fileBase}-qr.svg`)
    setTimeout(() => URL.revokeObjectURL(href), 1000)
  } catch {
    toast.error('Could not create the QR code')
  }
}

/** Saves the picture itself; if the host refuses a cross-origin fetch, opens it to save by hand. */
export async function downloadImage(url: string, fileBase: string) {
  try {
    const res = await fetch(url)
    if (!res.ok) throw new Error(String(res.status))
    const blob = await res.blob()
    const ext = blob.type.split('/')[1]?.replace('jpeg', 'jpg') || 'png'
    const href = URL.createObjectURL(blob)
    downloadHref(href, `${fileBase}.${ext}`)
    setTimeout(() => URL.revokeObjectURL(href), 1000)
  } catch {
    window.open(url, '_blank', 'noopener,noreferrer')
  }
}
