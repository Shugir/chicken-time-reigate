'use client'

import { useState } from 'react'
// Self-hosted Oswald: no request to fonts.googleapis.com at dev or build time.
import '@fontsource-variable/oswald'
import { MapPin, Phone, Mail, Clock, Send, CheckCircle, ChevronDown } from 'lucide-react'
import type { FaqItem } from '@/lib/marketing-settings'
import type { PublicSocialLink } from '@/lib/marketing/public'
import { SocialLinks } from '@/components/marketing/SocialLinks'
import { contactValue, useStoreSnapshot } from '@/lib/use-vat-display'
import { groupHours } from '@/lib/store-status'

const oswald = { variable: "[--font-oswald:'Oswald Variable']" }

const SUBJECTS = [
  'General Enquiry',
  'Order Issue',
  'Feedback & Suggestions',
  'Catering & Events',
  'Press & Media',
  'Other',
]

type FormState = { name: string; email: string; subject: string; message: string }
const EMPTY: FormState = { name: '', email: '', subject: '', message: '' }

function InputField({
  label, id, type = 'text', value, onChange, required = true,
}: {
  label: string; id: keyof FormState; type?: string;
  value: string; onChange: (v: string) => void; required?: boolean
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="font-bold uppercase tracking-[0.12em] text-zinc-400">
        {label}{required && <span className="text-brand-red ml-0.5">*</span>}
      </label>
      <input
        id={id}
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        required={required}
        className="w-full border border-white/12 rounded-xl px-4 py-3 text-white bg-[#0f0d0d] outline-none transition-colors duration-150 focus:border-brand-red focus-visible:ring-2 focus-visible:ring-brand-red/30 placeholder:text-zinc-500"
        placeholder={`Your ${label.toLowerCase()}`}
      />
    </div>
  )
}

export default function ContactPageClient({ faq = [], socials = [] }: { faq?: FaqItem[]; socials?: PublicSocialLink[] }) {
  // Contact details come from /admin/settings; a blank one is left out, never faked.
  const store = useStoreSnapshot()
  const storeAddress = contactValue(store?.store_address)
  const storePhone = contactValue(store?.contact_phone)
  const storeEmail = contactValue(store?.contact_email) ?? 'contact@newchickentime.com'
  const hours = groupHours(store?.business_hours)
  const [form, setForm] = useState<FormState>(EMPTY)
  const [submitted, setSubmitted] = useState(false)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  function set(field: keyof FormState) {
    return (value: string) => setForm((f) => ({ ...f, [field]: value }))
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setSending(true)
    setError(null)
    try {
      const res = await fetch('/api/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      })
      if (!res.ok) {
        const data = await res.json().catch(() => null) as { error?: string } | null
        setError(data?.error ?? 'Your message could not be sent. Please try again.')
        return
      }
      setSubmitted(true)
    } catch {
      setError('Your message could not be sent. Check your connection and try again.')
    } finally {
      setSending(false)
    }
  }

  return (
    <div className={`${oswald.variable} min-h-screen bg-[#0f0d0d]`}>

      {/* ── Header ── */}
      <header className="bg-brand-dark text-white px-6 py-20 relative overflow-hidden">
        <div
          className="absolute inset-0 opacity-[0.03] pointer-events-none"
          style={{
            backgroundImage:
              'repeating-linear-gradient(45deg,#fff,#fff 1px,transparent 1px,transparent 32px)',
          }}
        />
        <div className="relative max-w-5xl mx-auto">
          <h1
            className="text-white leading-none animate-fade-up"
            style={{
              fontFamily: 'var(--font-oswald)',
              fontSize: 'clamp(60px, 12vw, 130px)',
              fontWeight: 700,
              letterSpacing: '-0.03em',
            }}
          >
            FIND<br />
            <span className="text-brand-red">US.</span>
          </h1>
          <p className="mt-6 text-lg max-w-md animate-fade-in" style={{ animationDelay: '0.2s' }}>
            Questions, feedback, or just want to say hello — we&apos;re always here.
          </p>
        </div>
      </header>

      {/* ── Main two-column ── */}
      <main className="max-w-6xl mx-auto px-6 py-14 grid grid-cols-1 lg:grid-cols-5 gap-10">

        {/* LEFT: Contact form (wider) */}
        <div className="lg:col-span-3 bg-[#171515] rounded-2xl border border-white/8 p-8">
          <h2
            className="text-white mb-1"
            style={{ fontFamily: 'var(--font-oswald)', fontSize: '28px', fontWeight: 700, letterSpacing: '0.02em' }}
          >
            SEND A MESSAGE
          </h2>
          <p className="text-zinc-400 mb-8">We typically reply within a few hours.</p>

          {submitted ? (
            <div className="flex flex-col items-center justify-center py-16 gap-4 text-center">
              <CheckCircle size={52} className="text-brand-red" />
              <h3
                className="text-white"
                style={{ fontFamily: 'var(--font-oswald)', fontSize: '26px', fontWeight: 700 }}
              >
                MESSAGE SENT!
              </h3>
              <p className="text-sm max-w-xs">
                Thanks for reaching out. We&apos;ll get back to you as soon as possible.
              </p>
              <button
                onClick={() => { setForm(EMPTY); setSubmitted(false) }}
                className="mt-4 font-bold text-brand-red hover:underline uppercase tracking-wider"
              >
                Send another message
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                <InputField label="Full Name"  id="name"  value={form.name}  onChange={set('name')}  />
                <InputField label="Email"      id="email" value={form.email} onChange={set('email')} type="email" />
              </div>

              {/* Subject select */}
              <div className="flex flex-col gap-1.5">
                <label htmlFor="subject" className="font-bold uppercase tracking-[0.12em] text-zinc-400">
                  Subject<span className="text-brand-red ml-0.5">*</span>
                </label>
                <select
                  id="subject"
                  value={form.subject}
                  onChange={(e) => set('subject')(e.target.value)}
                  required
                  className="w-full border border-white/12 rounded-xl px-4 py-3 text-white bg-[#0f0d0d] outline-none transition-colors duration-150 cursor-pointer focus:border-brand-red focus-visible:ring-2 focus-visible:ring-brand-red/30 appearance-none"
                  style={{ backgroundImage: "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' viewBox='0 0 24 24' fill='none' stroke='%236b7280' stroke-width='2'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E\")", backgroundRepeat: 'no-repeat', backgroundPosition: 'right 14px center' }}
                >
                  <option value="" disabled>Select a subject</option>
                  {SUBJECTS.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
              </div>

              {/* Message */}
              <div className="flex flex-col gap-1.5">
                <label htmlFor="message" className="font-bold uppercase tracking-[0.12em] text-zinc-400">
                  Message<span className="text-brand-red ml-0.5">*</span>
                </label>
                <textarea
                  id="message"
                  value={form.message}
                  onChange={(e) => set('message')(e.target.value)}
                  required
                  rows={5}
                  placeholder="Tell us what's on your mind..."
                  className="w-full border border-white/12 rounded-xl px-4 py-3 text-white bg-[#0f0d0d] outline-none transition-colors duration-150 resize-none focus:border-brand-red focus-visible:ring-2 focus-visible:ring-brand-red/30 placeholder:text-zinc-500"
                />
              </div>

              {error && (
                <p role="alert" className="text-sm text-red-400">{error}</p>
              )}

              <button
                type="submit"
                disabled={sending}
                className="w-full flex items-center justify-center gap-2.5 bg-brand-red hover:bg-red-700 active:bg-red-800 disabled:opacity-60 disabled:cursor-not-allowed text-white font-black py-4 rounded-xl transition-colors shadow-red-500/20"
              >
                <Send size={17} />
                <span style={{ fontFamily: 'var(--font-oswald)', fontSize: '18px', letterSpacing: '0.06em' }}>
                  {sending ? 'SENDING…' : 'SEND MESSAGE'}
                </span>
              </button>
            </form>
          )}
        </div>

        {/* RIGHT: Info panel */}
        <div className="lg:col-span-2 flex flex-col gap-6">

          {/* Contact details */}
          <div className="bg-[#171515] border border-white/8 text-white rounded-2xl p-7 space-y-5">
            <h3
              style={{ fontFamily: 'var(--font-oswald)', fontSize: '20px', fontWeight: 700, letterSpacing: '0.06em' }}
              className="text-white mb-1"
            >
              CONTACT INFO
            </h3>
            {[
              { Icon: MapPin, label: storeAddress },
              { Icon: Phone, label: storePhone },
              { Icon: Mail,  label: storeEmail },
            ].filter((row): row is { Icon: typeof MapPin; label: string } => Boolean(row.label)).map(({ Icon, label }) => (
              <div key={label} className="flex items-start gap-3">
                <Icon size={17} className="text-brand-red shrink-0 mt-0.5" />
                <span className="text-sm leading-snug">{label}</span>
              </div>
            ))}
          </div>

          {/* Follow us: only when marketing settings have at least one valid profile. */}
          {socials.length > 0 && (
            <div className="bg-[#171515] border border-white/8 text-white rounded-2xl p-7">
              <h3
                style={{ fontFamily: 'var(--font-oswald)', fontSize: '20px', fontWeight: 700, letterSpacing: '0.06em' }}
                className="text-white mb-4"
              >
                FOLLOW US
              </h3>
              <SocialLinks socials={socials} />
            </div>
          )}

          {/* Opening hours: from /admin/settings, left out while none are set */}
          {hours.length > 0 && (
            <div className="bg-[#171515] rounded-2xl border border-white/8 p-7">
              <div className="flex items-center gap-2 mb-5">
                <Clock size={17} className="text-brand-red" />
                <h3
                  style={{ fontFamily: 'var(--font-oswald)', fontSize: '20px', fontWeight: 700, letterSpacing: '0.06em' }}
                  className="text-white"
                >
                  OPENING HOURS
                </h3>
              </div>
              <div className="space-y-3">
                {hours.map(({ label, time }) => {
                  // Closing earlier than opening means a late night, past midnight.
                  const [open, close] = time.split('–')
                  const isLate = close < open
                  return (
                    <div key={label} className="flex items-center justify-between gap-4 py-2 border-b border-white/8 last:border-b-0">
                      <span className="text-zinc-400 font-medium">{label}</span>
                      <span className={`text-sm font-bold tabular-nums shrink-0 ${isLate ? 'text-brand-red' : 'text-white'}`}>
                        {time}
                      </span>
                    </div>
                  )
                })}
              </div>
              <p className="text-zinc-400 mt-4">
                Last orders 30 minutes before closing.
              </p>
            </div>
          )}

          {/* Map placeholder */}
          <div className="rounded-2xl overflow-hidden relative bg-[#171515] border border-white/8 aspect-[4/3] flex items-end">
            {/* Stylised grid map feel */}
            <div
              className="absolute inset-0 opacity-10"
              style={{
                backgroundImage:
                  'repeating-linear-gradient(0deg,#fff,#fff 1px,transparent 1px,transparent 40px),' +
                  'repeating-linear-gradient(90deg,#fff,#fff 1px,transparent 1px,transparent 40px)',
              }}
            />
            {/* Decorative road lines */}
            <div className="absolute inset-0 flex items-center justify-center opacity-20">
              <div className="w-full h-[2px] bg-[#171515]" />
            </div>
            <div className="absolute inset-0 flex items-center justify-center opacity-20">
              <div className="w-[2px] h-full bg-[#171515]" />
            </div>

            {/* Centre pin */}
            <div className="absolute inset-0 flex items-center justify-center">
              <div className="flex flex-col items-center gap-1">
                <div className="w-10 h-10 rounded-full bg-brand-red flex items-center justify-center shadow-red-900/40">
                  <MapPin size={20} className="text-white" />
                </div>
                <div className="w-2 h-2 rounded-full bg-brand-red/40" />
              </div>
            </div>

            {/* Bottom label */}
            <div className="relative z-10 w-full bg-gradient-to-t from-brand-dark/90 to-transparent p-5">
              {storeAddress && <p className="text-xs font-bold">{storeAddress}</p>}
              <a
                href={`https://maps.google.com/?q=${encodeURIComponent(storeAddress ?? 'New Chicken Time, Reigate')}`}
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs font-semibold hover:underline mt-0.5 inline-block"
              >
                Open in Google Maps →
              </a>
            </div>
          </div>

        </div>
      </main>

      {/* FAQ: published marketing_faqs, the same list that feeds the FAQPage JSON-LD
          on this page. Collapsible, but every answer is in the HTML for crawlers. */}
      {faq.length > 0 && (
        <section aria-labelledby="faq-heading" className="max-w-6xl mx-auto px-4 sm:px-6 pb-16">
          <div className="bg-[#171515] border border-white/8 rounded-2xl p-5 sm:p-8">
            <h2
              id="faq-heading"
              className="text-white mb-1"
              style={{ fontFamily: 'var(--font-oswald)', fontSize: '28px', fontWeight: 700, letterSpacing: '0.02em' }}
            >
              FREQUENTLY ASKED QUESTIONS
            </h2>
            <p className="text-zinc-400 mb-4">Delivery, allergens, opening hours and ordering.</p>

            <div className="divide-y divide-white/8">
              {faq.map((item, i) => (
                <details key={item.question} open={i === 0} className="group py-1">
                  <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded-lg py-3 font-bold text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-red [&::-webkit-details-marker]:hidden">
                    <span>{item.question}</span>
                    <ChevronDown size={18} className="shrink-0 text-brand-red transition-transform group-open:rotate-180" aria-hidden="true" />
                  </summary>
                  <p className="pb-4 pr-8 leading-relaxed text-zinc-400 whitespace-pre-line">{item.answer}</p>
                </details>
              ))}
            </div>
          </div>
        </section>
      )}
    </div>
  )
}
