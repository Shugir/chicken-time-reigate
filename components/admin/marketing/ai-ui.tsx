'use client'

import { useState } from 'react'
import toast from 'react-hot-toast'
import { Info, Loader2, Sparkles } from 'lucide-react'
import type { SeoDraft, SeoDraftMode } from '@/lib/ai/marketing-prompts'

/** POSTs to an admin AI route; throws the server's calm message on failure. */
export async function requestAi<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`/api/admin/marketing/ai/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(json?.error || 'The AI Assistant is unavailable right now.')
  return json as T
}

export function AiOffNote() {
  return (
    <p role="status" className="flex items-start gap-2 rounded-xl border border-zinc-700 bg-zinc-950/40 p-3 text-sm text-zinc-300">
      <Info className="mt-0.5 h-4 w-4 shrink-0 text-zinc-400" aria-hidden="true" />
      <span className="min-w-0 break-words">AI Assistant ready — add <code className="text-zinc-100">DEEPINFRA_API_KEY</code> in Vercel Environment Variables to activate.</span>
    </p>
  )
}

const draftButton =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-zinc-700 px-4 text-sm font-semibold text-zinc-200 hover:bg-zinc-800 transition-colors disabled:opacity-50 disabled:cursor-not-allowed focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-red'

/** "Draft with AI": fetches a draft and hands it over for review. Never saves. */
export function AiDraftButton<M extends SeoDraftMode>({ mode, enabled, onDraft, label = 'Draft with AI' }: {
  mode: M
  enabled: boolean
  onDraft: (draft: Extract<SeoDraft, { mode: M }>) => void
  label?: string
}) {
  const [busy, setBusy] = useState(false)
  const run = async () => {
    setBusy(true)
    try {
      onDraft(await requestAi<Extract<SeoDraft, { mode: M }>>('seo-draft', { mode }))
      toast.success('Draft ready. Review it, then save.')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'The AI Assistant is unavailable right now.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <button type="button" className={draftButton} disabled={!enabled || busy} onClick={run}
      title={enabled ? undefined : 'Add DEEPINFRA_API_KEY in Vercel to activate'}>
      {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Sparkles className="h-4 w-4" aria-hidden="true" />}
      {busy ? 'Drafting…' : label}
    </button>
  )
}
