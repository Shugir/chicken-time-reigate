'use client'

import { useEffect, useRef, useState, type ChangeEvent } from 'react'
import { Check, ImageIcon, Loader2, RotateCcw, Upload, X } from 'lucide-react'
import toast from 'react-hot-toast'
import { Section, StatusBadge } from '@/components/admin/settings/settings-ui'
import { HERO_MAX_BYTES, HERO_MIN, HERO_VIEWS, type HeroViewCheck } from '@/lib/homepage/hero'
import type { HomepageSettings } from '@/lib/homepage/server'
import { publish } from './HomepageClient'

/** Big photos are saved again as JPG, at the same size in pixels, so they fit the upload limit. */
async function shrink(file: File): Promise<Blob> {
  if (file.size <= HERO_MAX_BYTES) return file
  try {
    const bitmap = await createImageBitmap(file)
    const canvas = document.createElement('canvas')
    canvas.width = bitmap.width
    canvas.height = bitmap.height
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#0A0A0A' // behind any see-through parts, as on the homepage
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(bitmap, 0, 0)
    return await new Promise<Blob>((resolve) => canvas.toBlob((b) => resolve(b ?? file), 'image/jpeg', 0.9))
  } catch {
    return file // not a picture the browser can open: the server says what is wrong
  }
}

export function HeroEditor({ saved, onSaved }: { saved: string | null; onSaved: (s: HomepageSettings) => void }) {
  // undefined: nothing waiting. null: the default picture is waiting to be published.
  const [draft, setDraft] = useState<string | null | undefined>(undefined)
  const [busy, setBusy] = useState<'upload' | 'publish' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [checks, setChecks] = useState<HeroViewCheck[] | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const waiting = draft !== undefined
  const shown = waiting ? draft : saved

  function reset() { setDraft(undefined); setError(null); setChecks(null) }

  async function upload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = '' // so the same file can be chosen again
    if (!file) return
    reset()
    setBusy('upload')
    try {
      const form = new FormData()
      form.append('file', await shrink(file), file.name)
      const res = await fetch('/api/admin/homepage/hero', { method: 'POST', body: form })
      const body = await res.json().catch(() => ({}))
      setChecks(body.views ?? null)
      if (res.ok) setDraft(body.path)
      else setError(body.error ?? (res.status === 413 ? 'The picture file is too big. Use one of 4 MB or smaller.' : 'The picture could not be uploaded. Please try again.'))
    } catch {
      setError('The picture could not be uploaded. Check your connection and try again.')
    } finally {
      setBusy(null)
    }
  }

  async function goLive() {
    if (draft === undefined) return
    setBusy('publish')
    try {
      onSaved(await publish({ hero_image: draft }))
      reset()
      toast.success('The new homepage picture is live')
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(null)
    }
  }

  return (
    <Section id="hero" icon={ImageIcon} title="Main picture" description="The big picture behind “The best crispy chicken in Reigate”."
      action={<StatusBadge tone={waiting ? 'warn' : 'good'}>{waiting ? 'Preview, not live yet' : saved ? 'Your picture is live' : 'Default picture is live'}</StatusBadge>}>
      <p id="hero-rules" className="text-sm text-zinc-400">
        JPG, PNG or WebP, at least <strong className="text-zinc-200 tabular-nums">{HERO_MIN.width} x {HERO_MIN.height} pixels</strong> and at most twice as wide as it is tall.
        2400 x 1500 is a good size. Keep the food near the middle: phones show only a narrow strip from the centre.
      </p>

      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" onChange={upload} className="sr-only" tabIndex={-1}
          aria-label="New homepage picture" />
        <button type="button" onClick={() => input.current?.click()} disabled={busy !== null} aria-describedby="hero-rules"
          className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-zinc-800 px-4 text-sm font-semibold text-white hover:bg-zinc-700 disabled:opacity-50">
          {busy === 'upload' ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Upload className="h-4 w-4" aria-hidden="true" />}
          {busy === 'upload' ? 'Checking the picture…' : 'Upload a new picture'}
        </button>
        {saved !== null && draft !== null && (
          <button type="button" onClick={() => { reset(); setDraft(null) }} disabled={busy !== null}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-zinc-700 px-4 text-sm font-semibold text-zinc-200 hover:bg-zinc-800 disabled:opacity-50">
            <RotateCcw className="h-4 w-4" aria-hidden="true" /> Go back to the default picture
          </button>
        )}
      </div>

      {error && (
        <div role="alert" className="rounded-xl border border-red-800/60 bg-red-950/30 p-4 text-sm text-red-200">
          <p className="font-bold">The homepage was not changed.</p>
          <p className="mt-1">{error}</p>
        </div>
      )}

      {checks && (
        <ul className="grid gap-2 sm:grid-cols-3" aria-label="Checks on the picture">
          {checks.map((c) => (
            <li key={c.key} className={`flex items-start gap-2 rounded-xl border p-3 text-sm ${c.ok ? 'border-zinc-800 bg-zinc-950/40' : 'border-red-800/60 bg-red-950/20'}`}>
              {c.ok ? <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" /> : <X className="mt-0.5 h-4 w-4 shrink-0 text-red-400" aria-hidden="true" />}
              <span className="min-w-0">
                <span className="block font-semibold text-white">{c.label}</span>
                <span className="block text-xs text-zinc-400 tabular-nums">{c.problem ?? `Sharp enough. Shows ${Math.floor(c.visible * 100)}% of the picture`}</span>
              </span>
            </li>
          ))}
        </ul>
      )}

      <div>
        <h3 className="mb-3 text-sm font-semibold text-zinc-200">{waiting ? 'How it will look' : 'How it looks now'}</h3>
        <div className="grid gap-4 md:grid-cols-[375fr_768fr]">
          {HERO_VIEWS.map((v) => (
            <PreviewFrame key={v.key} view={v} image={shown} className={v.key === 'desktop' ? 'md:col-span-2' : ''} />
          ))}
        </div>
      </div>

      {waiting && (
        <div className="flex flex-col gap-3 rounded-xl border border-amber-700/60 bg-amber-950/30 p-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm font-semibold text-amber-200">Check that the food looks right in all three views, then publish.</p>
          <div className="grid grid-cols-2 gap-2 sm:flex sm:shrink-0">
            <button type="button" onClick={reset} disabled={busy !== null} className="min-h-11 rounded-lg bg-zinc-800 px-4 text-sm font-semibold text-white hover:bg-zinc-700 disabled:opacity-50">Cancel</button>
            <button type="button" onClick={goLive} disabled={busy !== null}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-brand-red px-5 text-sm font-bold text-white hover:bg-red-700 disabled:opacity-50">
              {busy === 'publish' && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />} Publish
            </button>
          </div>
        </div>
      )}
    </Section>
  )
}

/** The hero in a frame the real size of the screen, scaled down to fit, so nothing about it is imitated. */
function PreviewFrame({ view, image, className }: { view: (typeof HERO_VIEWS)[number]; image: string | null; className: string }) {
  const box = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(0)
  useEffect(() => {
    if (!box.current) return
    const watch = new ResizeObserver(([entry]) => setScale(entry.contentRect.width / view.width))
    watch.observe(box.current)
    return () => watch.disconnect()
  }, [view.width])

  return (
    <figure className={`min-w-0 ${className}`}>
      <figcaption className="mb-1.5 text-xs font-semibold text-zinc-400">
        {view.label} <span className="font-normal tabular-nums text-zinc-500">{view.width} x {view.height}</span>
      </figcaption>
      <div ref={box} inert className="relative w-full overflow-hidden rounded-xl border border-white/10 bg-black" style={{ aspectRatio: `${view.width} / ${view.height}` }}>
        <iframe
          title={`${view.label} preview`}
          src={`/preview/home${image ? `?image=${encodeURIComponent(image)}` : ''}`}
          width={view.width} height={view.height}
          className="absolute left-0 top-0 max-w-none origin-top-left border-0"
          style={{ transform: `scale(${scale})` }}
        />
      </div>
    </figure>
  )
}
