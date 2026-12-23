'use client'

import { useState } from 'react'
import Link from 'next/link'
import { AlertTriangle, CheckCircle2, Copy, ExternalLink, Loader2, RefreshCw, XCircle } from 'lucide-react'
import { GROUP_LABELS, feedItemName, type AuditGroup, type AuditResult, type AuditStatus } from '@/lib/marketing/visibility-audit'
import { CANONICAL_SITE_URL, MERCHANT_FEED_PATH, PROMOTIONS_FEED_PATH } from '@/lib/seo/site-config'
import { StatusBadge, type Tone } from '@/components/admin/settings/settings-ui'

const STATUS: Record<AuditStatus, { label: string; tone: Tone; icon: typeof CheckCircle2; color: string }> = {
  pass:    { label: 'Pass',          tone: 'good', icon: CheckCircle2,  color: 'text-emerald-400' },
  warning: { label: 'Warning',       tone: 'warn', icon: AlertTriangle, color: 'text-amber-400' },
  action:  { label: 'Action needed', tone: 'bad',  icon: XCircle,       color: 'text-red-400' },
}

const FEED_URL = `${CANONICAL_SITE_URL}${MERCHANT_FEED_PATH}`

const GROUP_ORDER: AuditGroup[] = ['seo', 'aeo', 'geo', 'social']

const site = encodeURIComponent(CANONICAL_SITE_URL)
const EXTERNAL = [
  { label: 'Google Rich Results Test', href: `https://search.google.com/test/rich-results?url=${site}` },
  { label: 'Schema.org Validator', href: `https://validator.schema.org/#url=${site}` },
  { label: 'Google PageSpeed Insights', href: `https://pagespeed.web.dev/analysis?url=${site}` },
]

const PROMPTS = [
  { engine: 'ChatGPT', text: 'What are the best fried chicken takeaways in Reigate, Surrey? Include opening hours and whether they deliver.' },
  { engine: 'Gemini', text: 'Where can I order fried chicken for delivery in Reigate or Redhill tonight?' },
  { engine: 'Perplexity', text: 'Tell me about Chicken Time Reigate: menu, prices, opening hours and how to order online.' },
]

const button =
  'inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg px-4 text-sm font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-red disabled:opacity-60'

function CopyButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <button type="button" aria-label={`Copy ${label}`}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text)
          setCopied(true)
          setTimeout(() => setCopied(false), 2000)
        } catch { /* clipboard blocked: the prompt stays selectable */ }
      }}
      className={`${button} shrink-0 border border-zinc-700 text-zinc-200 hover:bg-zinc-800`}>
      <Copy className="w-4 h-4" aria-hidden="true" /> <span aria-live="polite">{copied ? 'Copied' : 'Copy'}</span>
    </button>
  )
}

export function VisibilityAudit({ initial }: { initial: AuditResult }) {
  const [result, setResult] = useState(initial)
  const [running, setRunning] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const rerun = async () => {
    setRunning(true)
    setError(null)
    try {
      const res = await fetch('/api/admin/marketing/visibility-audit', { cache: 'no-store' })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json?.error || 'Could not run the audit')
      setResult(json as AuditResult)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not run the audit')
    } finally {
      setRunning(false)
    }
  }

  const feed = result.merchantFeed
  const skippedImage = feed?.skipped.filter((x) => x.reason === 'image').map(feedItemName) ?? []
  const skippedPrice = feed?.skipped.filter((x) => x.reason === 'price').map(feedItemName) ?? []
  const action = result.checks.filter((c) => c.status === 'action').length
  const warnings = result.checks.filter((c) => c.status === 'warning').length
  const ranAt = new Date(result.generatedAt).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/London' })

  return (
    <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8 py-6 space-y-6">
      {/* Summary */}
      <section aria-labelledby="audit-summary" className="rounded-2xl border border-zinc-800 bg-zinc-900 p-4 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <h2 id="audit-summary" className="text-2xl sm:text-3xl font-bold text-white tabular-nums">
              {result.passed} / {result.total} <span className="text-base font-semibold text-zinc-400">checks passed</span>
            </h2>
            <p className="mt-1 text-sm text-zinc-400">
              {action} action needed · {warnings} warning{warnings === 1 ? '' : 's'} · last run <span className="tabular-nums">{ranAt}</span>
            </p>
          </div>
          <button type="button" onClick={rerun} disabled={running} className={`${button} bg-brand-red text-white hover:bg-red-700`}>
            {running ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <RefreshCw className="w-4 h-4" aria-hidden="true" />}
            {running ? 'Running…' : 'Re-run audit'}
          </button>
        </div>
        <ul className="mt-5 grid grid-cols-2 gap-2 lg:grid-cols-4">
          {GROUP_ORDER.map((g) => {
            const { passed, total } = result.groups[g]
            return (
              <li key={g}>
                <a href={`#group-${g}`} className="flex min-h-11 flex-col rounded-xl border border-zinc-800 bg-zinc-950/40 px-3 py-2.5 hover:border-zinc-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-red">
                  <span className="text-xs font-semibold text-zinc-400">{GROUP_LABELS[g]}</span>
                  <span className={`text-lg font-bold tabular-nums ${passed === total ? 'text-emerald-300' : 'text-white'}`}>{passed} / {total}</span>
                </a>
              </li>
            )
          })}
        </ul>
        {error && <p role="alert" className="mt-4 text-sm text-red-300">{error}</p>}
      </section>

      {/* Checks by group */}
      {GROUP_ORDER.map((g) => (
        <section key={g} id={`group-${g}`} aria-labelledby={`group-${g}-title`} className="scroll-mt-20 rounded-2xl border border-zinc-800 bg-zinc-900">
          <header className="flex items-center justify-between gap-3 border-b border-zinc-800 px-4 py-4 sm:px-6">
            <h2 id={`group-${g}-title`} className="text-base font-bold text-white">{GROUP_LABELS[g]}</h2>
            <span className="text-sm font-semibold tabular-nums text-zinc-400">{result.groups[g].passed} / {result.groups[g].total} passed</span>
          </header>
          <ul className="divide-y divide-zinc-800">
            {result.checks.filter((c) => c.group === g).map((c) => {
              const st = STATUS[c.status]
              const Icon = st.icon
              return (
                <li key={c.id} className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-start sm:justify-between sm:px-6">
                  <div className="flex min-w-0 gap-3">
                    <Icon className={`mt-0.5 h-5 w-5 shrink-0 ${st.color}`} aria-hidden="true" />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-bold text-white">{c.label}</p>
                        <StatusBadge tone={st.tone}>{st.label}</StatusBadge>
                      </div>
                      <p className="mt-1 text-sm text-zinc-400 break-words">{c.detail}</p>
                    </div>
                  </div>
                  {c.fixHref && c.status !== 'pass' && (
                    <Link href={c.fixHref} className={`${button} shrink-0 border border-zinc-700 text-zinc-200 hover:bg-zinc-800 sm:ml-4`}>
                      {c.fixLabel ?? 'Fix'}
                    </Link>
                  )}
                </li>
              )
            })}
          </ul>
        </section>
      ))}

      {/* Google Merchant Center feed */}
      <section aria-labelledby="merchant-title" className="rounded-2xl border border-zinc-800 bg-zinc-900 p-4 sm:p-6 space-y-4">
        <div>
          <h2 id="merchant-title" className="text-base font-bold text-white">Google Merchant Center feed</h2>
          <p className="mt-0.5 text-sm text-zinc-400">
            In Merchant Center choose Add products from a file, then Scheduled fetch, and paste this URL. Prices match the live menu, Price Booster included.
          </p>
        </div>
        <div className="flex flex-col gap-2 rounded-xl border border-zinc-800 bg-zinc-950/40 p-3 sm:flex-row sm:items-center sm:justify-between">
          <code className="min-w-0 break-all text-sm text-zinc-200">{FEED_URL}</code>
          <div className="flex shrink-0 gap-2">
            <CopyButton text={FEED_URL} label="feed URL" />
            <a href={MERCHANT_FEED_PATH} target="_blank" rel="noopener noreferrer"
              className={`${button} border border-zinc-700 text-zinc-200 hover:bg-zinc-800`}>
              Open XML <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="sr-only">(opens in a new tab)</span>
            </a>
          </div>
        </div>
        {feed ? (
          <>
            <p className="text-sm text-zinc-300">
              <span className="font-bold text-white tabular-nums">{feed.products}</span> menu items and{' '}
              <span className="font-bold text-white tabular-nums">{feed.deals}</span> deals are in the product feed.
            </p>
            <p className="text-sm text-zinc-300">
              <span className="font-bold text-white tabular-nums">{feed.promotions}</span> deals are in the promotions feed:{' '}
              <a href={PROMOTIONS_FEED_PATH} target="_blank" rel="noopener noreferrer" className="break-all font-semibold text-brand-red hover:underline">
                {CANONICAL_SITE_URL}{PROMOTIONS_FEED_PATH}
                <span className="sr-only"> (opens in a new tab)</span>
              </a>
            </p>
            {skippedImage.length + skippedPrice.length + feed.missingDescription.length > 0 && (
              <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-3 text-sm text-zinc-300 space-y-2">
                {skippedImage.length > 0 && (
                  <p><span className="font-semibold text-amber-300">Left out, no photo ({skippedImage.length}):</span> {skippedImage.join(', ')}</p>
                )}
                {skippedPrice.length > 0 && (
                  <p><span className="font-semibold text-amber-300">Left out, no fixed price ({skippedPrice.length}):</span> {skippedPrice.join(', ')}</p>
                )}
                {feed.missingDescription.length > 0 && (
                  <p><span className="font-semibold text-amber-300">No description, a generic one is used ({feed.missingDescription.length}):</span> {feed.missingDescription.join(', ')}</p>
                )}
                <p className="flex flex-wrap gap-x-4">
                  <Link href="/admin" className="inline-flex min-h-11 items-center font-semibold text-brand-red hover:underline">Open Menu Manager</Link>
                  <Link href="/admin/deals" className="inline-flex min-h-11 items-center font-semibold text-brand-red hover:underline">Open Deals</Link>
                </p>
              </div>
            )}
          </>
        ) : (
          <p role="status" className="text-sm text-amber-300">Could not read the feed contents just now. Re-run the audit to try again.</p>
        )}
      </section>

      {/* Verify externally */}
      <section aria-labelledby="verify-title" className="rounded-2xl border border-zinc-800 bg-zinc-900 p-4 sm:p-6 space-y-5">
        <div>
          <h2 id="verify-title" className="text-base font-bold text-white">Verify externally</h2>
          <p className="mt-0.5 text-sm text-zinc-400">This audit checks what the site emits. These tools confirm how Google and AI assistants read it.</p>
        </div>
        <div className="grid gap-2 sm:grid-cols-3">
          {EXTERNAL.map((l) => (
            <a key={l.href} href={l.href} target="_blank" rel="noopener noreferrer"
              className={`${button} border border-zinc-700 text-zinc-200 hover:bg-zinc-800`}>
              {l.label} <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="sr-only">(opens in a new tab)</span>
            </a>
          ))}
        </div>

        <div>
          <h3 className="text-sm font-bold text-white">AI search test prompts</h3>
          <p className="mt-0.5 text-sm text-zinc-400">Paste these into each assistant and check that Chicken Time appears with the right details.</p>
          <ul className="mt-3 space-y-2">
            {PROMPTS.map((p) => (
              <li key={p.engine} className="flex flex-col gap-2 rounded-xl border border-zinc-800 bg-zinc-950/40 p-3 sm:flex-row sm:items-center sm:justify-between">
                <p className="min-w-0 text-sm text-zinc-300"><span className="font-bold text-white">{p.engine}:</span> {p.text}</p>
                <CopyButton text={p.text} label={`${p.engine} prompt`} />
              </li>
            ))}
          </ul>
        </div>

        <div className="rounded-xl border border-zinc-800 bg-zinc-950/40 p-4 text-sm text-zinc-300">
          <p className="font-bold text-white">Google Business Profile</p>
          <p className="mt-1">
            Local and AI answers lean heavily on your Google Business Profile. Keep its name, address, phone, hours and
            website ({CANONICAL_SITE_URL.replace('https://', '')}) identical to this site, and add fresh photos regularly.
          </p>
          <a href="https://business.google.com/" target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex min-h-11 items-center gap-1.5 font-semibold text-brand-red hover:underline">
            Open Google Business Profile <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="sr-only">(opens in a new tab)</span>
          </a>
        </div>
      </section>
    </div>
  )
}
