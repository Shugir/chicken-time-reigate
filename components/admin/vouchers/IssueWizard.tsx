'use client'

import { useEffect, useRef, useState, type FormEvent } from 'react'
import toast from 'react-hot-toast'
import { ArrowLeft, ArrowRight, Loader2, Search } from 'lucide-react'
import { Field, inputClass } from '@/components/admin/settings/settings-ui'
import { isYmd, londonToday, ukDate } from '@/lib/reports/periods'
import { slotDays, type Booklet } from '@/lib/vouchers/booklet'
import { ruleSummary, type Campaign } from '@/lib/vouchers/campaign'
import type { VoucherCustomer } from '@/lib/vouchers/inspect'
import { checkIssueRequest, MAX_PRINT_CODES, SEGMENTS, type BatchSummary, type Delivery, type IssueRequest, type Segment } from '@/lib/vouchers/issuing'
import { Alert, api, Choice, ConfirmDialog, messageOf, plural, primaryButton, quietButton } from './shared'

const STEPS = ['Offer', 'Who it is for', 'Delivery'] as const
type TargetType = IssueRequest['target']['type']
const TARGETS: { id: TargetType; label: string; hint: string }[] = [
  { id: 'customer', label: 'One customer', hint: 'Find them by name, email or phone' },
  { id: 'segment', label: 'A group of customers', hint: 'One code each, chosen by order history' },
  { id: 'print', label: 'Print batch', hint: 'Codes with no owner, for leaflets and cards' },
]

/** A customer as the search here returns them. */
type Recipient = VoucherCustomer & { email_opt_in: boolean; email_unsubscribed: boolean }

export function IssueWizard({ campaigns, booklets, startWith, onIssued, busy }: {
  campaigns: Campaign[] | null
  booklets: Booklet[] | null
  startWith: IssueRequest['source']
  onIssued: (batch: BatchSummary) => void
  busy: boolean
}) {
  const [step, setStep] = useState(startWith.id ? 1 : 0)
  const [source, setSource] = useState(startWith)
  const [target, setTarget] = useState<TargetType>('customer')
  const [customer, setCustomer] = useState<Recipient | null>(null)
  const [segment, setSegment] = useState<Segment>('all')
  const [count, setCount] = useState<{ segment: Segment; customers: number | null; emailable: number; error?: string } | null>(null)
  const [quantity, setQuantity] = useState('100')
  const [maxUses, setMaxUses] = useState('1')
  const [delivery, setDelivery] = useState<Exclude<Delivery, 'print'> | null>(null)
  const [name, setName] = useState('')
  const [validFrom, setValidFrom] = useState(() => londonToday(new Date()))
  const [validUntil, setValidUntil] = useState(() => londonToday(new Date(Date.now() + 30 * 86_400_000)))
  const [error, setError] = useState('')
  const [issuing, setIssuing] = useState(false)
  const [confirming, setConfirming] = useState<IssueRequest | null>(null)
  /** The id of the request as filled in: pressing again after a lost reply repeats it, an edit makes a new one. */
  const attempt = useRef({ form: '', id: '' })
  const heading = useRef<HTMLHeadingElement>(null)

  const active = campaigns?.filter((c) => c.is_active) ?? []
  // A booklet can go out only while every campaign in it is on.
  const ready = booklets?.filter((b) => b.is_active && b.slots.length > 1 && b.slots.every((s) => active.some((c) => c.id === s.campaign_id))) ?? []
  const isBooklet = source.type === 'booklet'
  const campaign = isBooklet ? undefined : active.find((c) => c.id === source.id)
  const booklet = isBooklet ? ready.find((b) => b.id === source.id) : undefined
  const offer = campaign?.customer_title ?? booklet?.title
  const perPerson = booklet?.slots.length ?? 1
  const maxQuantity = Math.floor(MAX_PRINT_CODES / perPerson)
  const group = count?.segment === segment ? count : null
  const people = group?.customers ?? null
  // A group is only emailed where somebody opted in. One customer staff picked by hand can be
  // emailed unless they unsubscribed, and is by default: wallet only has to be chosen.
  // The database applies the same rule to each person, again as each email is sent.
  const canEmail = target === 'customer' ? !!customer?.email && !customer.email_unsubscribed : target === 'segment' && people !== null && group!.emailable > 0
  const how: Delivery = target === 'print' ? 'print' : canEmail ? delivery ?? (target === 'customer' ? 'email' : 'wallet') : 'wallet'

  // The size of the group as it is now, whenever it matters to what is on screen.
  useEffect(() => {
    if (step === 0 || target !== 'segment') return
    let stale = false
    api<{ customers: number; emailable: number }>(`audience?segment=${segment}`)
      .then((r) => { if (!stale) setCount({ segment, customers: r.customers, emailable: r.emailable }) })
      .catch((err) => { if (!stale) setCount({ segment, customers: null, emailable: 0, error: messageOf(err) }) })
    return () => { stale = true }
  }, [step, target, segment])

  function go(next: number) {
    setError('')
    setStep(next)
    requestAnimationFrame(() => heading.current?.focus())
  }

  const who = target === 'customer' ? (customer?.full_name || customer?.email || '')
    : target === 'segment' ? SEGMENTS.find((s) => s.id === segment)!.label : 'Print'
  const suggestedName = offer ? `${campaign?.name ?? booklet?.title} – ${who}`.slice(0, 80) : ''

  function next() {
    if (step === 0 && !offer) return setError(isBooklet ? 'Choose a booklet.' : 'Choose a campaign.')
    if (step === 1) {
      if (target === 'customer' && !customer) return setError('Find and choose a customer.')
      if (target === 'segment' && people === 0) return setError('Nobody is in that group at the moment.')
      if (target === 'print') {
        if (!/^\d+$/.test(quantity) || Number(quantity) < 1 || Number(quantity) > maxQuantity) return setError(`Enter between 1 and ${maxQuantity.toLocaleString('en-GB')} ${isBooklet ? 'booklets' : 'codes'}.`)
        if (!/^\d+$/.test(maxUses) || Number(maxUses) < 1 || Number(maxUses) > 1000) return setError('Enter between 1 and 1,000 uses per code.')
      }
    }
    go(step + 1)
  }

  function submit(e: FormEvent) {
    e.preventDefault()
    const form = {
      name: name.trim() || suggestedName, source,
      target: target === 'customer' ? { type: 'customer', userId: customer?.user_id }
        : target === 'segment' ? { type: 'segment', segment }
        : { type: 'print', quantity: Number(quantity), maxUses: Number(maxUses) },
      delivery: how, validFrom, validUntil: isBooklet ? null : validUntil,
    }
    const key = JSON.stringify(form)
    if (attempt.current.form !== key) attempt.current = { form: key, id: crypto.randomUUID() }
    const checked = checkIssueRequest({ ...form, id: attempt.current.id }, new Date())
    if (!checked.ok) return setError(checked.error)
    setError('')
    // A group, or anybody's inbox, gets a second look first.
    if (target === 'segment' || checked.value.delivery === 'email') setConfirming(checked.value)
    else issue(checked.value).catch((err) => setError(messageOf(err)))
  }

  async function issue(request: IssueRequest) {
    setIssuing(true)
    try {
      const { batch } = await api<{ batch: BatchSummary }>('batches', 'POST', request)
      attempt.current = { form: '', id: '' }
      toast.success(`${plural(batch.issued, 'code')} issued`)
      setCustomer(null); setName(''); setCount(null); setDelivery(null)
      go(0)
      onIssued(batch)
    } finally {
      setIssuing(false)
    }
  }

  const recipients = target === 'customer' ? who : `${people === null ? 'the customers' : plural(people, 'customer')} in “${who}”`
  const groupSize = !group ? 'Counting customers…' : group.error ?? (
    <><strong className="text-lg tabular-nums text-white">{plural(people ?? 0, 'customer')}</strong> in segment — <strong className="text-lg tabular-nums text-white">{group.emailable.toLocaleString('en-GB')}</strong> opted in for email</>
  )
  const emailHint = target === 'customer' ? (
    !customer?.email ? 'This customer has no email address.'
      : customer.email_unsubscribed ? 'This customer has unsubscribed from voucher emails.'
        : `Sent straight away to ${customer.email}.${customer.email_opt_in ? '' : ' They have not ticked marketing emails, so only send what they would expect.'}`
  ) : canEmail ? `A personal email with their ${isBooklet ? 'whole booklet' : 'code'}, only to those who opted in.`
    : group && !group.error ? 'Nobody in this group has opted in to voucher emails.' : 'Available once we know who has opted in.'
  return (
    <section aria-labelledby="issue-title" className="rounded-2xl border border-white/8 bg-[#171515] p-4 sm:p-5">
      <h2 id="issue-title" className="text-lg font-bold">Issue vouchers</h2>
      <ol className="mt-3 grid grid-cols-3 gap-2 text-xs font-semibold sm:text-sm">
        {STEPS.map((label, i) => (
          <li key={label} aria-current={i === step ? 'step' : undefined} className={`border-t-2 pt-2 ${i <= step ? 'border-brand-red text-white' : 'border-white/10 text-zinc-500'}`}>{i + 1}. {label}</li>
        ))}
      </ol>

      <form onSubmit={submit} noValidate className="mt-5 space-y-5">
        <h3 ref={heading} tabIndex={-1} className="text-base font-bold focus:outline-none">
          {step === 0 ? 'Which offer?' : step === 1 ? 'Who is it for?' : 'How and when?'}
        </h3>

        {step === 0 && (
          <>
            <fieldset className="grid gap-2 sm:grid-cols-2">
              <legend className="sr-only">Campaign or booklet</legend>
              <Choice type="radio" name="source" title="Single campaign" hint="One voucher each" checked={!isBooklet} onChange={() => { setSource({ type: 'campaign', id: '' }); setError('') }} />
              <Choice type="radio" name="source" title="Booklet" hint="Two to four vouchers each, with their own dates" checked={isBooklet} onChange={() => { setSource({ type: 'booklet', id: '' }); setError('') }} />
            </fieldset>
            {isBooklet ? (
              booklets && campaigns && ready.length === 0
                ? <p className="text-sm text-zinc-400">There are no booklets ready to issue. Create one on the Booklets tab, with every campaign in it switched on.</p>
                : (
                  <Field id="issue-booklet" label="Choose the booklet" hint="Only active booklets are listed.">
                    <select id="issue-booklet" className={inputClass} value={booklet ? source.id : ''} disabled={!booklets || !campaigns} onChange={(e) => { setSource({ type: 'booklet', id: e.target.value }); setError('') }}>
                      <option value="">Choose a booklet</option>
                      {ready.map((b) => <option key={b.id} value={b.id}>{b.title} – {plural(b.slots.length, 'voucher')}</option>)}
                    </select>
                  </Field>
                )
            ) : campaigns && active.length === 0
              ? <p className="text-sm text-zinc-400">There are no active campaigns. Create one on the Campaigns tab first.</p>
              : (
                <Field id="issue-campaign" label="Campaign" hint={campaign ? ruleSummary(campaign) : 'Only active campaigns are listed.'}>
                  <select id="issue-campaign" className={inputClass} value={campaign ? source.id : ''} disabled={!campaigns} onChange={(e) => { setSource({ type: 'campaign', id: e.target.value }); setError('') }}>
                    <option value="">Choose a campaign</option>
                    {active.map((c) => <option key={c.id} value={c.id}>{c.name} – {c.customer_title}</option>)}
                  </select>
                </Field>
              )}
          </>
        )}

        {step === 1 && (
          <>
            <fieldset className="grid gap-2 md:grid-cols-3">
              <legend className="sr-only">Who it is for</legend>
              {TARGETS.map((t) => <Choice key={t.id} type="radio" name="target" title={t.label} hint={t.hint} checked={target === t.id} onChange={() => { setTarget(t.id); setError('') }} />)}
            </fieldset>
            {target === 'customer' && <CustomerPicker chosen={customer} onChoose={(c) => { setCustomer(c); setError('') }} />}
            {target === 'segment' && (
              <>
                <fieldset className="grid gap-2 sm:grid-cols-2">
                  <legend className="sr-only">Group of customers</legend>
                  {SEGMENTS.map((s) => <Choice key={s.id} type="radio" name="segment" title={s.label} hint={s.hint} checked={segment === s.id} onChange={() => { setSegment(s.id); setError('') }} />)}
                </fieldset>
                <p aria-live="polite" className="text-sm text-zinc-300">
                  {groupSize}
                </p>
                <p className="text-xs text-zinc-400">Staff and unconfirmed accounts are left out. Customers who have not opted in can still get the voucher in their wallet.</p>
              </>
            )}
            {target === 'print' && (
              <div className="grid gap-4 sm:grid-cols-2">
                <Field id="issue-quantity" label={isBooklet ? 'How many booklets?' : 'How many codes?'} hint={`Up to ${maxQuantity.toLocaleString('en-GB')} in a batch.${isBooklet ? ` Each has ${perPerson} codes.` : ''}`}>
                  <input id="issue-quantity" inputMode="numeric" className={inputClass} value={quantity} onChange={(e) => setQuantity(e.target.value.trim())} />
                </Field>
                <Field id="issue-uses" label="Uses per code" hint="1 for a leaflet, more for a code people share.">
                  <input id="issue-uses" inputMode="numeric" className={inputClass} value={maxUses} onChange={(e) => setMaxUses(e.target.value.trim())} />
                </Field>
              </div>
            )}
          </>
        )}

        {step === 2 && (
          <>
            {target === 'print' ? (
              <p className="text-sm text-zinc-300">Creates {plural(Number(quantity) * perPerson, 'code')}{isBooklet && ` in ${plural(Number(quantity), 'booklet')}`}. Print them on A5 or A4, or download a CSV, from the batch list below.</p>
            ) : (
              <fieldset className="grid gap-2 sm:grid-cols-2">
                <legend className="sr-only">Delivery</legend>
                <Choice type="radio" name="delivery" title="Add to wallet" hint="Shows under Vouchers in their account. No email." checked={how === 'wallet'} onChange={() => setDelivery('wallet')} />
                <Choice type="radio" name="delivery" title="Add to wallet and email" hint={emailHint} disabled={!canEmail} checked={how === 'email'} onChange={() => setDelivery('email')} />
              </fieldset>
            )}
            {target === 'segment' && <p aria-live="polite" className="text-sm text-zinc-300">{groupSize}</p>}
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="sm:col-span-2">
                <Field id="issue-name" label="Batch name" hint="Only staff see this.">
                  <input id="issue-name" className={inputClass} value={name} maxLength={80} placeholder={suggestedName} onChange={(e) => setName(e.target.value)} />
                </Field>
              </div>
              <Field id="issue-from" label="First day"><input id="issue-from" type="date" className={inputClass} value={validFrom} onChange={(e) => setValidFrom(e.target.value)} /></Field>
              {!isBooklet && <Field id="issue-until" label="Last day"><input id="issue-until" type="date" className={inputClass} value={validUntil} min={validFrom} onChange={(e) => setValidUntil(e.target.value)} /></Field>}
            </div>
            {booklet && isYmd(validFrom) && (
              <ul aria-label="Voucher dates" className="space-y-1 text-sm tabular-nums text-zinc-300">
                {booklet.slots.map((s, i) => {
                  const { from, until } = slotDays(s, validFrom)
                  return <li key={i}><strong className="text-white">{s.label ?? `Voucher ${i + 1}`}</strong>: {active.find((c) => c.id === s.campaign_id)?.customer_title}, {ukDate(from)} to {ukDate(until)}</li>
                })}
              </ul>
            )}
            <p className="text-sm text-zinc-300">
              <strong className="text-white">{offer}</strong> for {target === 'print' ? `${plural(Number(quantity), isBooklet ? 'printed booklet' : 'printed code')}, ${plural(Number(maxUses), 'use')} per code` : recipients}.
            </p>
          </>
        )}

        {error && <Alert>{error}</Alert>}
        <div className="flex flex-wrap gap-2">
          {step > 0 && <button type="button" className={quietButton} onClick={() => go(step - 1)} disabled={issuing}><ArrowLeft className="h-4 w-4" aria-hidden="true" />Back</button>}
          {step < 2
            ? <button key="next" type="button" className={primaryButton} onClick={next} disabled={!campaigns}>Next<ArrowRight className="h-4 w-4" aria-hidden="true" /></button>
            : (
              <button key="issue" type="submit" className={primaryButton} disabled={issuing || busy}>
                {issuing && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}{busy ? 'Sending emails…' : how === 'print' ? 'Create codes' : how === 'email' ? 'Issue and email' : 'Issue vouchers'}
              </button>
            )}
        </div>
      </form>

      {confirming && (
        <ConfirmDialog danger={false} title={confirming.delivery === 'email' ? 'Issue and email now?' : 'Issue to this group?'}
          confirmLabel={confirming.delivery === 'email' ? 'Issue and email' : 'Issue vouchers'} onConfirm={() => issue(confirming)} onClose={() => setConfirming(null)}>
          <p><strong className="text-white">{offer}</strong> goes to {recipients}.</p>
          {confirming.delivery === 'email' && (
            <p>{target === 'segment' && group && `${group.emailable.toLocaleString('en-GB')} opted in and will be emailed. Everyone else gets it in their wallet only. `}{target === 'customer' && customer && `It will be emailed to ${customer.email}. `}An email cannot be taken back.</p>
          )}
        </ConfirmDialog>
      )}
    </section>
  )
}

function CustomerPicker({ chosen, onChoose }: { chosen: Recipient | null; onChoose: (c: Recipient | null) => void }) {
  const [q, setQ] = useState('')
  const [found, setFound] = useState<Recipient[] | null>(null)
  const [searching, setSearching] = useState(false)
  const [error, setError] = useState('')

  async function search() {
    if (q.trim().length < 3) return setError('Enter at least 3 characters.')
    setSearching(true)
    setError('')
    try {
      setFound((await api<{ customers: Recipient[] }>('audience', 'POST', { q })).customers)
    } catch (err) {
      setError(messageOf(err))
    } finally {
      setSearching(false)
    }
  }

  if (chosen) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-brand-red bg-brand-red/10 px-4 py-3">
        <p className="min-w-0 text-sm"><strong className="block break-words">{chosen.full_name || 'No name'}</strong><span className="break-all text-zinc-300">{chosen.email}{chosen.phone && ` · ${chosen.phone}`}</span></p>
        <button type="button" className={quietButton} onClick={() => onChoose(null)}>Change</button>
      </div>
    )
  }
  return (
    <div className="space-y-3">
      <Field id="customer-search" label="Find the customer" error={error}>
        <div className="flex gap-2">
          <input id="customer-search" type="search" className={`${inputClass} min-w-0`} placeholder="Name, email or phone" value={q} onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void search() } }} />
          <button type="button" className={`${quietButton} shrink-0`} onClick={() => void search()} disabled={searching}>
            {searching ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Search className="h-4 w-4" aria-hidden="true" />}Search
          </button>
        </div>
      </Field>
      <div aria-live="polite">
        {found?.length === 0 && <p className="text-sm text-zinc-400">No customers found.</p>}
        {!!found?.length && (
          <ul className="max-h-80 space-y-2 overflow-y-auto p-0.5" aria-label="Customers found">
            {found.map((c) => (
              <li key={c.user_id}>
                <button type="button" onClick={() => onChoose(c)} className="min-h-11 w-full rounded-lg border border-white/10 px-4 py-2.5 text-left text-sm hover:bg-white/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red">
                  <strong className="block break-words">{c.full_name || 'No name'}</strong>
                  <span className="break-all text-zinc-400">{c.email}{c.phone && ` · ${c.phone}`}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}
