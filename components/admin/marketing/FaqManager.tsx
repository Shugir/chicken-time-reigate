'use client'

import { useState } from 'react'
import toast from 'react-hot-toast'
import { ArrowDown, ArrowUp, HelpCircle, Loader2, Pencil, Plus, Sparkles, Trash2 } from 'lucide-react'
import { FAQ_ANSWER_MAX, FAQ_QUESTION_MAX, type MarketingFaq } from '@/lib/marketing/faqs'
import { Field, Section, StatusBadge, Switch, inputClass } from '@/components/admin/settings/settings-ui'
import { AiDraftButton } from './ai-ui'

const API = '/api/admin/marketing/faqs'

async function call<T>(url: string, init: RequestInit): Promise<T> {
  const res = await fetch(url, { ...init, headers: { 'Content-Type': 'application/json' } })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(json?.error || 'Request failed')
  return json as T
}

const button =
  'inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg px-4 text-sm font-semibold transition-colors disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-red'
const primary = `${button} bg-brand-red text-white hover:bg-red-700`
const secondary = `${button} border border-zinc-700 text-zinc-200 hover:bg-zinc-800`
const iconButton =
  'inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 disabled:opacity-30 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-red'

function FaqEditor({ initial, onCancel, onSave, busy, idPrefix }: {
  initial: { question: string; answer: string }
  onCancel?: () => void
  onSave: (value: { question: string; answer: string }) => void
  busy: boolean
  idPrefix: string
}) {
  const [question, setQuestion] = useState(initial.question)
  const [answer, setAnswer] = useState(initial.answer)
  const ready = question.trim() !== '' && answer.trim() !== ''
  return (
    <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (ready) onSave({ question, answer }) }}>
      <Field id={`${idPrefix}-q`} label="Question">
        <input id={`${idPrefix}-q`} className={inputClass} value={question} maxLength={FAQ_QUESTION_MAX}
          placeholder="Do you deliver to Redhill?" onChange={(e) => setQuestion(e.target.value)} />
      </Field>
      <Field id={`${idPrefix}-a`} label="Answer" hint="Lead with the direct answer (Yes / No / the fact), then the detail.">
        <textarea id={`${idPrefix}-a`} className={`${inputClass} min-h-24`} rows={3} value={answer} maxLength={FAQ_ANSWER_MAX}
          placeholder="Yes. We deliver to Redhill and most RH1 and RH2 postcodes." onChange={(e) => setAnswer(e.target.value)} />
      </Field>
      <div className="flex flex-wrap justify-end gap-2">
        {onCancel && <button type="button" onClick={onCancel} className={secondary} disabled={busy}>Cancel</button>}
        <button type="submit" className={primary} disabled={busy || !ready}>
          {busy && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />} Save question
        </button>
      </div>
    </form>
  )
}

/**
 * AEO FAQ manager over marketing_faqs. Every action saves at once and the list
 * is replaced by the server's copy, so order and publish state never drift.
 */
export function FaqManager({ initial, legacyCount, aiEnabled = false }: { initial: MarketingFaq[]; legacyCount: number; aiEnabled?: boolean }) {
  const [faqs, setFaqs] = useState(initial)
  const [busy, setBusy] = useState<string | null>(null)
  const [editing, setEditing] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [prefill, setPrefill] = useState({ question: '', answer: '' })
  const [aiDrafts, setAiDrafts] = useState<{ question: string; answer: string }[]>([])

  const run = async (key: string, fn: () => Promise<MarketingFaq[]>, success?: string) => {
    setBusy(key)
    try {
      setFaqs(await fn())
      if (success) toast.success(success)
      return true
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Request failed')
      return false
    } finally {
      setBusy(null)
    }
  }

  const create = async (v: { question: string; answer: string }) => {
    if (await run('new', () => call(API, { method: 'POST', body: JSON.stringify(v) }), 'Question added')) {
      setAdding(false)
      setAiDrafts((list) => list.filter((d) => d.question !== prefill.question))
    }
  }
  const update = async (id: string, v: Partial<Pick<MarketingFaq, 'question' | 'answer' | 'is_published'>>, msg?: string) => {
    if (await run(id, () => call(`${API}/${id}`, { method: 'PATCH', body: JSON.stringify(v) }), msg)) setEditing(null)
  }
  const remove = (faq: MarketingFaq) => {
    if (!window.confirm(`Delete “${faq.question}”? This cannot be undone.`)) return
    void run(faq.id, () => call(`${API}/${faq.id}`, { method: 'DELETE' }), 'Question deleted')
  }
  const move = (index: number, delta: number) => {
    const ids = faqs.map((f) => f.id)
    const [id] = ids.splice(index, 1)
    ids.splice(index + delta, 0, id)
    void run('reorder', () => call(`${API}/reorder`, { method: 'POST', body: JSON.stringify({ ids }) }))
  }
  const addDefaults = (source: 'starter' | 'legacy') =>
    run(source, async () => {
      const out = await call<{ added: number; faqs: MarketingFaq[] }>(`${API}/starter`, { method: 'POST', body: JSON.stringify({ source }) })
      toast.success(out.added === 0 ? 'Nothing new to add: those questions already exist' : `${out.added} question${out.added === 1 ? '' : 's'} added`)
      return out.faqs
    })

  const published = faqs.filter((f) => f.is_published).length

  return (
    <Section id="faqs" icon={HelpCircle} title="AEO FAQ manager"
      description="Published questions appear on the Contact page and as FAQPage structured data that answer engines quote."
      action={<StatusBadge tone={published > 0 ? 'good' : 'neutral'}>{published} published</StatusBadge>}>
      {faqs.length === 0 && legacyCount > 0 && (
        <div className="rounded-xl border border-amber-700/50 bg-amber-950/20 p-4 text-sm text-amber-100">
          <p>The Contact page currently shows {legacyCount} question{legacyCount === 1 ? '' : 's'} from the older FAQ list. Once you add a question here, only this list is shown.</p>
          <button type="button" onClick={() => void addDefaults('legacy')} disabled={busy !== null} className={`${secondary} mt-3`}>
            {busy === 'legacy' && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />} Copy those {legacyCount} here
          </button>
        </div>
      )}

      {faqs.length === 0 ? (
        <p className="text-sm text-zinc-400">No questions yet. Add your own, or start from five editable Reigate takeaway drafts.</p>
      ) : (
        <ol className="space-y-3">
          {faqs.map((faq, i) => (
            <li key={faq.id} className={`rounded-xl border p-4 ${faq.is_published ? 'border-zinc-800 bg-zinc-950/40' : 'border-dashed border-zinc-700 bg-zinc-950/20'}`}>
              {editing === faq.id ? (
                <FaqEditor idPrefix={`faq-${faq.id}`} initial={faq} busy={busy === faq.id}
                  onCancel={() => setEditing(null)} onSave={(v) => void update(faq.id, v, 'Question saved')} />
              ) : (
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-bold tabular-nums text-zinc-500">Q{i + 1}</span>
                      <StatusBadge tone={faq.is_published ? 'good' : 'neutral'}>{faq.is_published ? 'Published' : 'Draft'}</StatusBadge>
                    </div>
                    <p className="mt-2 font-semibold text-white break-words">{faq.question}</p>
                    <p className="mt-1 text-sm text-zinc-400 whitespace-pre-line break-words">{faq.answer}</p>
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-1">
                    <Switch checked={faq.is_published} disabled={busy !== null}
                      label={faq.is_published ? `Unpublish “${faq.question}”` : `Publish “${faq.question}”`}
                      onChange={() => void update(faq.id, { is_published: !faq.is_published }, faq.is_published ? 'Unpublished' : 'Published')} />
                    <button type="button" className={iconButton} onClick={() => move(i, -1)} disabled={i === 0 || busy !== null} aria-label={`Move “${faq.question}” up`}>
                      <ArrowUp className="w-4 h-4" aria-hidden="true" />
                    </button>
                    <button type="button" className={iconButton} onClick={() => move(i, 1)} disabled={i === faqs.length - 1 || busy !== null} aria-label={`Move “${faq.question}” down`}>
                      <ArrowDown className="w-4 h-4" aria-hidden="true" />
                    </button>
                    <button type="button" className={iconButton} onClick={() => setEditing(faq.id)} disabled={busy !== null} aria-label={`Edit “${faq.question}”`}>
                      <Pencil className="w-4 h-4" aria-hidden="true" />
                    </button>
                    <button type="button" className={`${iconButton} text-red-400 hover:text-red-300 hover:bg-red-950/40`} onClick={() => remove(faq)} disabled={busy !== null} aria-label={`Delete “${faq.question}”`}>
                      <Trash2 className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ol>
      )}

      {aiDrafts.length > 0 && !adding && (
        <div className="space-y-2">
          <p className="text-sm font-semibold text-zinc-200">AI drafts — check each one before adding</p>
          <ul className="space-y-2">
            {aiDrafts.map((d) => (
              <li key={d.question} className="flex flex-col gap-3 rounded-xl border border-dashed border-zinc-700 p-4 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <p className="font-semibold text-white break-words">{d.question}</p>
                  <p className="mt-1 text-sm text-zinc-400 break-words">{d.answer}</p>
                </div>
                <button type="button" className={`${secondary} shrink-0`} disabled={busy !== null}
                  onClick={() => { setPrefill(d); setAdding(true) }}>
                  <Pencil className="w-4 h-4" aria-hidden="true" /> Review &amp; add
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {adding ? (
        <div className="rounded-xl border border-zinc-700 bg-zinc-950/40 p-4">
          <FaqEditor key={prefill.question} idPrefix="faq-new" initial={prefill} busy={busy === 'new'}
            onCancel={() => setAdding(false)} onSave={(v) => void create(v)} />
        </div>
      ) : (
        <div className="grid gap-2 sm:flex sm:flex-wrap">
          <button type="button" onClick={() => { setPrefill({ question: '', answer: '' }); setAdding(true) }} disabled={busy !== null} className={secondary}>
            <Plus className="w-4 h-4" aria-hidden="true" /> Add question
          </button>
          <button type="button" onClick={() => void addDefaults('starter')} disabled={busy !== null} className={secondary}>
            {busy === 'starter' ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Sparkles className="w-4 h-4" aria-hidden="true" />}
            Add Starter Takeaway FAQs
          </button>
          <AiDraftButton mode="faqs" label="Draft FAQs with AI" enabled={aiEnabled && busy === null} onDraft={({ faqs: drafts }) => setAiDrafts(drafts)} />
        </div>
      )}
      <p className="text-xs text-zinc-500">Starter questions are added as drafts and never replace existing ones. Check and publish each one.</p>
    </Section>
  )
}
