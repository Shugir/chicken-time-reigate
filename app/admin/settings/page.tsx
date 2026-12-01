'use client'

import { useState, useEffect, useRef } from 'react'
import {
  Settings, Loader2, Check, X, Clock, Store, UploadCloud,
  Phone, Mail, MapPin, Calendar, AlertTriangle, Plus, Trash2, Receipt,
  HardHat, ExternalLink,
} from 'lucide-react'
import Image from 'next/image'
import { supabase } from '@/lib/supabase-browser'
import AdminSidebar from '@/components/admin/admin-sidebar'
import { DAYS, DayKey } from '@/lib/store-status'
import { MAINTENANCE_MESSAGE_MAX, MAINTENANCE_ETA_MAX } from '@/lib/maintenance/settings'
import toast from 'react-hot-toast'

const DAY_LABELS: Record<DayKey, string> = {
  monday: 'Monday', tuesday: 'Tuesday', wednesday: 'Wednesday',
  thursday: 'Thursday', friday: 'Friday', saturday: 'Saturday', sunday: 'Sunday',
}

interface DayHours { enabled: boolean; open: string; close: string }
type BusinessHours = Record<DayKey, DayHours>
interface Holiday { date: string; note?: string }

interface StoreSettings {
  id:                   number
  is_open:              boolean
  is_accepting_orders:  boolean
  prep_time_minutes:    number
  logo_url:             string | null
  contact_email:        string | null
  contact_phone:        string | null
  store_address:        string | null
  business_hours:       BusinessHours
  holidays:             Holiday[]
  email_sender_name:    string
  email_sender_address: string | null
  show_vat:             boolean
  vat_rate:             number | string  // Postgres numeric arrives as a string ("20.00")
  maintenance_mode:     boolean
  maintenance_message:  string | null
  maintenance_eta:      string | null
}

const DEFAULT_HOURS: BusinessHours = {
  monday:    { enabled: true,  open: '11:00', close: '22:00' },
  tuesday:   { enabled: true,  open: '11:00', close: '22:00' },
  wednesday: { enabled: true,  open: '11:00', close: '22:00' },
  thursday:  { enabled: true,  open: '11:00', close: '22:00' },
  friday:    { enabled: true,  open: '11:00', close: '23:00' },
  saturday:  { enabled: true,  open: '11:00', close: '23:00' },
  sunday:    { enabled: true,  open: '12:00', close: '21:00' },
}

type SaveState = 'idle' | 'saving' | 'saved' | 'error'

export default function SettingsPage() {
  const [settings, setSettings]       = useState<StoreSettings | null>(null)
  const [loading, setLoading]         = useState(true)

  // Kill switch
  const [killBusy, setKillBusy]       = useState(false)

  // Contact
  const [contactEmail, setContactEmail] = useState('')
  const [contactPhone, setContactPhone] = useState('')
  const [storeAddress, setStoreAddress] = useState('')
  const contactTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Email sender
  const [senderName, setSenderName]       = useState('')
  const [senderAddress, setSenderAddress] = useState('')
  const senderTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Hours
  const [hours, setHours]             = useState<BusinessHours>(DEFAULT_HOURS)
  const [hoursSave, setHoursSave]     = useState<SaveState>('idle')

  // Holidays
  const [holidays, setHolidays]       = useState<Holiday[]>([])
  const [newDate, setNewDate]         = useState('')
  const [newNote, setNewNote]         = useState('')
  const [holidaySaving, setHolidaySaving] = useState(false)

  // Prep + logo
  const [toggleBusy, setToggleBusy]   = useState(false)
  const [prepSave, setPrepSave]       = useState<SaveState>('idle')
  const [prepValue, setPrepValue]     = useState('')
  const prepTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [logoUploading, setLogoUploading] = useState(false)
  const [logoError, setLogoError]         = useState<string | null>(null)

  // VAT on receipts
  const [vatBusy, setVatBusy]   = useState(false)
  const [vatValue, setVatValue] = useState('')

  // Maintenance Mode: copy auto-saves on a debounce like the contact fields.
  const [maintenanceBusy, setMaintenanceBusy] = useState(false)
  const [maintenanceMessage, setMaintenanceMessage] = useState('')
  const [maintenanceEta, setMaintenanceEta] = useState('')
  const maintenanceTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    fetch('/api/admin/store-settings')
      .then(r => r.json())
      .then((data: StoreSettings) => {
        setSettings(data)
        setPrepValue(String(data.prep_time_minutes))
        setVatValue(String(Number(data.vat_rate ?? 20)))
        setContactEmail(data.contact_email ?? '')
        setContactPhone(data.contact_phone ?? '')
        setStoreAddress(data.store_address ?? '')
        setSenderName(data.email_sender_name ?? 'Restaurant Orders')
        setSenderAddress(data.email_sender_address ?? '')
        setHours(data.business_hours ?? DEFAULT_HOURS)
        setHolidays(data.holidays ?? [])
        setMaintenanceMessage(data.maintenance_message ?? '')
        setMaintenanceEta(data.maintenance_eta ?? '')
        setLoading(false)
      })
  }, [])

  async function patch(body: Record<string, unknown>) {
    const res = await fetch('/api/admin/store-settings', {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    })
    if (!res.ok) throw new Error('Save failed')
    return res.json() as Promise<StoreSettings>
  }

  // ── Kill switch ────────────────────────────────────────────────
  async function handleKillSwitch() {
    if (!settings || killBusy) return
    const next = !settings.is_accepting_orders
    setSettings(s => s ? { ...s, is_accepting_orders: next } : s)
    setKillBusy(true)
    try {
      const updated = await patch({ is_accepting_orders: next, is_open: next })
      setSettings(updated)
      toast(next ? '✅ Store accepting orders' : '🛑 Orders paused', { icon: next ? '✅' : '🛑' })
    } catch {
      setSettings(s => s ? { ...s, is_accepting_orders: !next } : s)
      toast.error('Failed to update')
    } finally {
      setKillBusy(false)
    }
  }

  // ── Contact auto-save ──────────────────────────────────────────
  function handleContactChange(field: string, value: string) {
    if (field === 'contact_email') setContactEmail(value)
    if (field === 'contact_phone') setContactPhone(value)
    if (field === 'store_address') setStoreAddress(value)
    if (contactTimer.current) clearTimeout(contactTimer.current)
    contactTimer.current = setTimeout(() => {
      patch({ [field]: value.trim() || null }).catch(() => {})
    }, 800)
  }

  // ── Email sender auto-save ─────────────────────────────────────
  function handleSenderChange(field: 'email_sender_name' | 'email_sender_address', value: string) {
    if (field === 'email_sender_name') setSenderName(value)
    else setSenderAddress(value)
    if (senderTimer.current) clearTimeout(senderTimer.current)
    senderTimer.current = setTimeout(() => {
      patch({ [field]: value.trim() || null }).catch(() => {})
    }, 800)
  }

  // ── Hours ──────────────────────────────────────────────────────
  function updateDay(day: DayKey, field: keyof DayHours, value: boolean | string) {
    setHours(h => ({ ...h, [day]: { ...h[day], [field]: value } }))
  }

  async function saveHours() {
    setHoursSave('saving')
    try {
      await patch({ business_hours: hours })
      setHoursSave('saved')
      setTimeout(() => setHoursSave('idle'), 1500)
    } catch {
      setHoursSave('error')
    }
  }

  // ── Holidays ───────────────────────────────────────────────────
  async function addHoliday() {
    if (!newDate) return
    const next = [...holidays, { date: newDate, note: newNote.trim() || undefined }]
      .sort((a, b) => a.date.localeCompare(b.date))
    setHolidaySaving(true)
    try {
      await patch({ holidays: next })
      setHolidays(next)
      setNewDate(''); setNewNote('')
    } catch { toast.error('Failed to save') } finally { setHolidaySaving(false) }
  }

  async function removeHoliday(date: string) {
    const next = holidays.filter(h => h.date !== date)
    try {
      await patch({ holidays: next })
      setHolidays(next)
    } catch { toast.error('Failed to remove') }
  }

  // ── Prep time ──────────────────────────────────────────────────
  function handlePrepChange(e: React.ChangeEvent<HTMLInputElement>) {
    const val = e.target.value; setPrepValue(val); setPrepSave('idle')
    if (prepTimer.current) clearTimeout(prepTimer.current)
    prepTimer.current = setTimeout(async () => {
      const parsed = parseInt(val, 10)
      if (isNaN(parsed) || parsed < 1 || parsed > 120) return
      setPrepSave('saving')
      try { const updated = await patch({ prep_time_minutes: parsed }); setSettings(updated); setPrepSave('saved'); setTimeout(() => setPrepSave('idle'), 1500) }
      catch { setPrepSave('error') }
    }, 700)
  }

  // ── VAT on receipts ────────────────────────────────────────────
  async function handleVatToggle() {
    if (!settings || vatBusy) return
    const next = !settings.show_vat
    setSettings(s => s ? { ...s, show_vat: next } : s); setVatBusy(true)
    try { const u = await patch({ show_vat: next }); setSettings(u); toast.success(next ? 'VAT line shown on receipts' : 'VAT line hidden') }
    catch { setSettings(s => s ? { ...s, show_vat: !next } : s); toast.error('Failed to update') }
    finally { setVatBusy(false) }
  }

  async function saveVatRate() {
    if (!settings) return
    const current = Number(settings.vat_rate)
    const parsed = Number(vatValue)
    if (vatValue.trim() === '' || !Number.isFinite(parsed) || parsed < 0 || parsed > 100) {
      setVatValue(String(current)); toast.error('VAT rate must be 0–100'); return
    }
    const rounded = Math.round(parsed * 100) / 100
    setVatValue(String(rounded))
    if (rounded === current) return
    try { const u = await patch({ vat_rate: rounded }); setSettings(u); toast.success('VAT rate saved') }
    catch { setVatValue(String(current)); toast.error('Failed to save') }
  }

  // ── Logo ───────────────────────────────────────────────────────
  async function handleToggle() {
    if (!settings || toggleBusy) return
    const next = !settings.is_open
    setSettings(s => s ? { ...s, is_open: next } : s); setToggleBusy(true)
    try { const u = await patch({ is_open: next }); setSettings(u) }
    catch { setSettings(s => s ? { ...s, is_open: !next } : s) }
    finally { setToggleBusy(false) }
  }

  // ── Maintenance Mode ───────────────────────────────────────────
  async function handleMaintenanceToggle() {
    if (!settings || maintenanceBusy) return
    const next = !settings.maintenance_mode
    // Optimistic: the switch flips immediately; a failed save flips it back.
    setSettings(s => s ? { ...s, maintenance_mode: next } : s)
    setMaintenanceBusy(true)
    try {
      const updated = await patch({ maintenance_mode: next })
      setSettings(updated)
      toast(next ? 'Maintenance Mode ON — site is hidden from customers' : 'Store is live again')
    } catch {
      setSettings(s => s ? { ...s, maintenance_mode: !next } : s)
      toast.error('Failed to update Maintenance Mode')
    } finally {
      setMaintenanceBusy(false)
    }
  }

  function handleMaintenanceCopy(field: 'maintenance_message' | 'maintenance_eta', value: string) {
    if (field === 'maintenance_message') setMaintenanceMessage(value)
    else setMaintenanceEta(value)
    if (maintenanceTimer.current) clearTimeout(maintenanceTimer.current)
    // The route trims and turns blank into null, so the page falls back to its default copy.
    maintenanceTimer.current = setTimeout(() => {
      patch({ [field]: value.trim() || null }).catch(() => toast.error('Failed to save'))
    }, 800)
  }

  async function handleLogoUpload(e: React.ChangeEvent<HTMLInputElement>) {    const file = e.target.files?.[0]; if (!file) return
    setLogoUploading(true); setLogoError(null)
    try {
      const { error: uploadError } = await supabase.storage.from('brand').upload('logos/logo', file, { upsert: true, contentType: file.type })
      if (uploadError) throw new Error(uploadError.message)
      const { data: { publicUrl } } = supabase.storage.from('brand').getPublicUrl('logos/logo')
      const u = await patch({ logo_url: `${publicUrl}?t=${Date.now()}` }); setSettings(u)
    } catch (err) { setLogoError(err instanceof Error ? err.message : 'Upload failed') }
    finally { setLogoUploading(false); e.target.value = '' }
  }

  if (loading) return (
    <div className="min-h-screen bg-zinc-950 text-white flex">
      <AdminSidebar />
      <main className="flex-1 flex items-center justify-center"><Loader2 className="w-8 h-8 text-zinc-600 animate-spin" /></main>
    </div>
  )

  const killOn = settings?.is_accepting_orders ?? true
  const maintenanceOn = settings?.maintenance_mode ?? false

  return (
    <div className="min-h-screen bg-zinc-950 text-white flex">
      <AdminSidebar />

      <main className="flex-1 flex flex-col min-w-0">
        <header className="flex items-center px-4 sm:px-8 py-5 border-b border-zinc-800 bg-zinc-900/50">
          <div>
            <h1 className="text-xl font-bold text-white">Store Settings</h1>
            <p className="text-sm text-zinc-500 mt-0.5">Operations, contact info, hours, and availability</p>
          </div>
        </header>

        <div className="flex-1 min-w-0 px-4 sm:px-8 py-8 overflow-auto">
          <div className="max-w-2xl space-y-5">

            {/* ── Emergency Kill Switch ── */}
            <div className={`rounded-2xl border p-6 transition-colors ${killOn ? 'bg-zinc-900 border-zinc-800' : 'bg-red-950/30 border-red-800/60'}`}>
              <div className="flex items-center justify-between gap-6">
                <div className="flex items-center gap-4">
                  <div className={`w-12 h-12 rounded-xl flex items-center justify-center shrink-0 ${killOn ? 'bg-emerald-500/15' : 'bg-red-500/20'}`}>
                    <AlertTriangle className={`w-6 h-6 ${killOn ? 'text-emerald-400' : 'text-red-400'}`} />
                  </div>
                  <div>
                    <p className="text-base font-bold text-white">Emergency Kill Switch</p>
                    <p className={`text-sm font-medium mt-0.5 ${killOn ? 'text-emerald-400' : 'text-red-400'}`}>
                      {killOn ? 'Accepting orders' : '🛑 Orders paused — checkout disabled'}
                    </p>
                  </div>
                </div>
                <button
                  role="switch" aria-checked={killOn} onClick={handleKillSwitch} disabled={killBusy}
                  className={`relative inline-flex h-9 w-16 shrink-0 cursor-pointer rounded-full transition-colors duration-200 disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-red focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-900 ${killOn ? 'bg-emerald-500' : 'bg-red-600'}`}
                >
                  <span className={`inline-block h-7 w-7 mt-1 transform rounded-full bg-white shadow-lg transition-transform duration-200 ${killOn ? 'translate-x-8' : 'translate-x-1'}`} />
                </button>
              </div>
              {!killOn && (
                <div className="mt-4 flex items-start gap-3 bg-red-500/10 border border-red-500/20 rounded-xl px-4 py-3">
                  <X className="w-4 h-4 text-red-400 mt-0.5 shrink-0" />
                  <p className="text-sm text-red-300 leading-snug">
                    Checkout is disabled site-wide. Customers see a &ldquo;currently closed&rdquo; banner. Business hours still apply when orders are re-enabled.
                  </p>
                </div>
              )}
            </div>

            {/* ── Maintenance Mode ── */}
            <div className={`rounded-2xl border p-6 transition-colors ${maintenanceOn ? 'bg-red-950/30 border-red-800/60' : 'bg-zinc-900 border-zinc-800'}`}>
              <div className="flex items-center justify-between gap-4">
                <div className="flex items-center gap-4 min-w-0">
                  <div className={`w-12 h-12 rounded-xl flex items-center justify-center shrink-0 ${maintenanceOn ? 'bg-red-500/20' : 'bg-emerald-500/15'}`}>
                    <HardHat className={`w-6 h-6 ${maintenanceOn ? 'text-red-400' : 'text-emerald-400'}`} />
                  </div>
                  <div className="min-w-0">
                    <p className="text-base font-bold text-white">Maintenance Mode</p>
                    <span className={`inline-flex items-center gap-1.5 mt-1 rounded-full px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide ${maintenanceOn ? 'bg-red-500/20 text-red-300' : 'bg-emerald-500/20 text-emerald-300'}`}>
                      <span className={`w-1.5 h-1.5 rounded-full ${maintenanceOn ? 'bg-red-400' : 'bg-emerald-400'}`} />
                      {maintenanceOn ? 'Maintenance Mode ON' : 'Store Live'}
                    </span>
                  </div>
                </div>
                <button
                  role="switch" aria-checked={maintenanceOn} aria-label="Maintenance Mode"
                  onClick={handleMaintenanceToggle} disabled={maintenanceBusy}
                  className={`relative inline-flex h-9 w-16 shrink-0 cursor-pointer rounded-full transition-colors duration-200 disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-red focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-900 ${maintenanceOn ? 'bg-red-600' : 'bg-zinc-700'}`}
                >
                  <span className={`inline-block h-7 w-7 mt-1 transform rounded-full bg-white shadow-lg transition-transform duration-200 ${maintenanceOn ? 'translate-x-8' : 'translate-x-1'}`} />
                </button>
              </div>

              <p className="mt-4 text-sm text-zinc-400 leading-relaxed">
                {maintenanceOn
                  ? 'Customers see the maintenance page and cannot order. Signed-in admins keep full access and can still test the site.'
                  : 'The site is live for everyone. Turning this on shows customers a maintenance page and blocks ordering until you switch it back.'}
              </p>

              <div className="mt-5 space-y-3">
                <div>
                  <div className="flex items-baseline justify-between gap-3 mb-1.5">
                    <label htmlFor="maintenance-message" className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Visitor message</label>
                    <span className={`text-[11px] tabular-nums ${maintenanceMessage.length > MAINTENANCE_MESSAGE_MAX ? 'text-red-400' : 'text-zinc-600'}`}>
                      {maintenanceMessage.length}/{MAINTENANCE_MESSAGE_MAX}
                    </span>
                  </div>
                  <textarea
                    id="maintenance-message" rows={3}
                    value={maintenanceMessage}
                    maxLength={MAINTENANCE_MESSAGE_MAX}
                    onChange={e => handleMaintenanceCopy('maintenance_message', e.target.value)}
                    placeholder="We're making a few quick improvements behind the scenes. Please check back shortly."
                    className="w-full bg-zinc-800 border border-zinc-700 rounded-lg px-4 py-2.5 text-sm text-white placeholder:text-zinc-600 resize-y focus:outline-none focus:ring-2 focus:ring-brand-red"
                  />
                  <p className="mt-1 text-[11px] text-zinc-600">Leave blank to use the standard message.</p>
                </div>

                <div>
                  <label htmlFor="maintenance-eta" className="block text-xs font-semibold uppercase tracking-wide text-zinc-500 mb-1.5">Estimated return (optional)</label>
                  <input
                    id="maintenance-eta" type="text"
                    value={maintenanceEta}
                    maxLength={MAINTENANCE_ETA_MAX}
                    onChange={e => handleMaintenanceCopy('maintenance_eta', e.target.value)}
                    placeholder="e.g. Back at 6:00 PM"
                    className="w-full bg-zinc-800 border border-zinc-700 rounded-lg px-4 py-2.5 text-sm text-white placeholder:text-zinc-600 focus:outline-none focus:ring-2 focus:ring-brand-red"
                  />
                </div>
              </div>

              <div className="mt-5 flex flex-wrap items-center gap-3">
                <a
                  href="/maintenance?preview=1" target="_blank" rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-zinc-800 text-zinc-300 hover:bg-zinc-700 hover:text-white text-xs font-bold transition-colors min-h-10"
                >
                  <ExternalLink className="w-3.5 h-3.5" /> Preview page
                </a>
                <a
                  href="/"
                  target="_blank" rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-zinc-800 text-zinc-300 hover:bg-zinc-700 hover:text-white text-xs font-bold transition-colors min-h-10"
                >
                  <Store className="w-3.5 h-3.5" /> View storefront
                </a>
                <p className="text-[11px] text-zinc-600 leading-snug">
                  Copy saves automatically. Preview opens what customers would see; because
                  you are signed in as staff you can still browse the live site.
                </p>
              </div>
            </div>

            {/* ── Contact Info ── */}
            <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-6">
              <div className="flex items-center gap-4 mb-5">
                <div className="w-12 h-12 rounded-xl bg-sky-500/15 flex items-center justify-center shrink-0">
                  <Phone className="w-6 h-6 text-sky-400" />
                </div>
                <div>
                  <p className="text-base font-semibold text-white">Contact Information</p>
                  <p className="text-sm text-zinc-500 mt-0.5">Displayed in footer and customer emails · auto-saves</p>
                </div>
              </div>
              <div className="space-y-3">
                <div className="relative">
                  <Phone className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500" />
                  <input type="tel" value={contactPhone} onChange={e => handleContactChange('contact_phone', e.target.value)}
                    placeholder="Phone (e.g. 01737 123456)"
                    className="w-full bg-zinc-800 border border-zinc-700 rounded-lg pl-10 pr-4 py-2.5 text-sm text-white placeholder:text-zinc-600 focus:outline-none focus:ring-2 focus:ring-brand-red" />
                </div>
                <div className="relative">
                  <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500" />
                  <input type="email" value={contactEmail} onChange={e => handleContactChange('contact_email', e.target.value)}
                    placeholder="Email (e.g. info@chickentime.co.uk)"
                    className="w-full bg-zinc-800 border border-zinc-700 rounded-lg pl-10 pr-4 py-2.5 text-sm text-white placeholder:text-zinc-600 focus:outline-none focus:ring-2 focus:ring-brand-red" />
                </div>
                <div className="relative">
                  <MapPin className="absolute left-3 top-3 w-4 h-4 text-zinc-500" />
                  <textarea value={storeAddress} onChange={e => handleContactChange('store_address', e.target.value)}
                    placeholder="Store address (e.g. 12 High Street, Reigate, Surrey RH2 9AZ)"
                    rows={2}
                    className="w-full bg-zinc-800 border border-zinc-700 rounded-lg pl-10 pr-4 py-2.5 text-sm text-white placeholder:text-zinc-600 focus:outline-none focus:ring-2 focus:ring-brand-red resize-none" />
                </div>
              </div>
            </div>

            {/* ── Email Notifications ── */}
            <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-6">
              <div className="flex items-center gap-4 mb-5">
                <div className="w-12 h-12 rounded-xl bg-rose-500/15 flex items-center justify-center shrink-0">
                  <Mail className="w-6 h-6 text-rose-400" />
                </div>
                <div>
                  <p className="text-base font-semibold text-white">Email Notifications</p>
                  <p className="text-sm text-zinc-500 mt-0.5">Sender shown on dispatched &amp; delivered emails · auto-saves</p>
                </div>
              </div>
              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-zinc-400 mb-1.5 uppercase tracking-wide">Sender name</label>
                  <input
                    type="text"
                    value={senderName}
                    onChange={e => handleSenderChange('email_sender_name', e.target.value)}
                    placeholder="e.g. Chicken Time Reigate"
                    className="w-full bg-zinc-800 border border-zinc-700 rounded-lg px-4 py-2.5 text-sm text-white placeholder:text-zinc-600 focus:outline-none focus:ring-2 focus:ring-brand-red"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-zinc-400 mb-1.5 uppercase tracking-wide">Sender email address</label>
                  <input
                    type="email"
                    value={senderAddress}
                    onChange={e => handleSenderChange('email_sender_address', e.target.value)}
                    placeholder="e.g. orders@chickentimesurrey.co.uk"
                    className="w-full bg-zinc-800 border border-zinc-700 rounded-lg px-4 py-2.5 text-sm text-white placeholder:text-zinc-600 focus:outline-none focus:ring-2 focus:ring-brand-red"
                  />
                  <p className="text-xs text-zinc-600 mt-1.5">Must match your SMTP_USER or be an alias on the same account.</p>
                </div>
              </div>
            </div>

            {/* ── Weekly Schedule ── */}
            <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-6">
              <div className="flex items-center justify-between gap-4 mb-5">
                <div className="flex items-center gap-4">
                  <div className="w-12 h-12 rounded-xl bg-violet-500/15 flex items-center justify-center shrink-0">
                    <Clock className="w-6 h-6 text-violet-400" />
                  </div>
                  <div>
                    <p className="text-base font-semibold text-white">Weekly Schedule</p>
                    <p className="text-sm text-zinc-500 mt-0.5">Controls automatic open/close times</p>
                  </div>
                </div>
                <button
                  onClick={saveHours} disabled={hoursSave === 'saving'}
                  className="flex items-center gap-2 px-4 py-2 bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white text-sm font-semibold rounded-lg transition-colors"
                >
                  {hoursSave === 'saving' ? <Loader2 className="w-4 h-4 animate-spin" /> : hoursSave === 'saved' ? <Check className="w-4 h-4" /> : <Settings className="w-4 h-4" />}
                  {hoursSave === 'saved' ? 'Saved' : 'Save Hours'}
                </button>
              </div>
              <div className="space-y-2">
                {DAYS.map(day => {
                  const h = hours[day]
                  return (
                    <div key={day} className={`flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 rounded-xl border transition-colors ${h.enabled ? 'bg-zinc-800/50 border-zinc-700/50' : 'bg-zinc-900 border-zinc-800/30 opacity-60'}`}>
                      <button
                        onClick={() => updateDay(day, 'enabled', !h.enabled)}
                        aria-pressed={h.enabled}
                        aria-label={`${DAY_LABELS[day]} open`}
                        className={`w-5 h-5 rounded border-2 flex items-center justify-center shrink-0 transition-colors ${h.enabled ? 'bg-violet-600 border-violet-600' : 'border-zinc-600'}`}
                      >
                        {h.enabled && <Check className="w-3 h-3 text-white" />}
                      </button>
                      <span className="text-sm font-medium text-white w-24 shrink-0">{DAY_LABELS[day]}</span>
                      {h.enabled ? (
                        <div className="flex items-center gap-2 ml-auto min-w-0">
                          <input type="time" value={h.open} onChange={e => updateDay(day, 'open', e.target.value)}
                            aria-label={`${DAY_LABELS[day]} opening time`}
                            className="min-w-0 bg-zinc-800 border border-zinc-700 rounded-lg px-2 sm:px-3 py-1.5 text-sm text-white focus:outline-none focus:ring-2 focus:ring-violet-500" />
                          <span className="text-zinc-500 text-sm shrink-0">–</span>
                          <input type="time" value={h.close} onChange={e => updateDay(day, 'close', e.target.value)}
                            aria-label={`${DAY_LABELS[day]} closing time`}
                            className="min-w-0 bg-zinc-800 border border-zinc-700 rounded-lg px-2 sm:px-3 py-1.5 text-sm text-white focus:outline-none focus:ring-2 focus:ring-violet-500" />
                        </div>
                      ) : (
                        <span className="ml-auto text-xs text-zinc-600 italic">Closed</span>
                      )}
                    </div>
                  )
                })}
              </div>
            </div>

            {/* ── Holiday Overrides ── */}
            <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-6">
              <div className="flex items-center gap-4 mb-5">
                <div className="w-12 h-12 rounded-xl bg-amber-500/15 flex items-center justify-center shrink-0">
                  <Calendar className="w-6 h-6 text-amber-400" />
                </div>
                <div>
                  <p className="text-base font-semibold text-white">Holiday Closures</p>
                  <p className="text-sm text-zinc-500 mt-0.5">Full-day closures for specific dates</p>
                </div>
              </div>

              {holidays.length > 0 && (
                <div className="space-y-2 mb-4">
                  {holidays.map(h => (
                    <div key={h.date} className="flex items-center justify-between gap-3 bg-zinc-800/50 border border-zinc-700/40 rounded-xl px-4 py-2.5">
                      <div>
                        <p className="text-sm font-semibold text-white">{h.date}</p>
                        {h.note && <p className="text-xs text-zinc-500">{h.note}</p>}
                      </div>
                      <button onClick={() => removeHoliday(h.date)} className="p-1.5 rounded-lg text-zinc-600 hover:text-red-400 hover:bg-red-500/10 transition-colors">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex gap-2">
                <input type="date" value={newDate} onChange={e => setNewDate(e.target.value)}
                  className="flex-1 bg-zinc-800 border border-zinc-700 rounded-lg px-3 py-2.5 text-sm text-white focus:outline-none focus:ring-2 focus:ring-amber-500/60" />
                <input type="text" value={newNote} onChange={e => setNewNote(e.target.value)}
                  placeholder="Note (e.g. Christmas Day)"
                  className="flex-1 bg-zinc-800 border border-zinc-700 rounded-lg px-3 py-2.5 text-sm text-white placeholder:text-zinc-600 focus:outline-none focus:ring-2 focus:ring-amber-500/60" />
                <button onClick={addHoliday} disabled={!newDate || holidaySaving}
                  className="flex items-center gap-2 px-4 py-2.5 bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-black text-sm font-semibold rounded-lg transition-colors">
                  {holidaySaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {/* ── Store Open Toggle (manual override) ── */}
            <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-6">
              <div className="flex items-center justify-between gap-6">
                <div className="flex items-center gap-4">
                  <div className={`w-12 h-12 rounded-xl flex items-center justify-center shrink-0 transition-colors ${settings?.is_open ? 'bg-emerald-500/15' : 'bg-red-500/15'}`}>
                    <Store className={`w-6 h-6 ${settings?.is_open ? 'text-emerald-400' : 'text-red-400'}`} />
                  </div>
                  <div>
                    <p className="text-base font-semibold text-white">Manual Open Override</p>
                    <p className={`text-sm font-medium mt-0.5 ${settings?.is_open ? 'text-emerald-400' : 'text-red-400'}`}>
                      {settings?.is_open ? 'Open' : 'Manually closed'}
                    </p>
                  </div>
                </div>
                <button role="switch" aria-checked={settings?.is_open} onClick={handleToggle} disabled={toggleBusy}
                  className={`relative inline-flex h-8 w-14 shrink-0 cursor-pointer rounded-full transition-colors duration-200 disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-red focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-900 ${settings?.is_open ? 'bg-emerald-500' : 'bg-zinc-700'}`}>
                  <span className={`inline-block h-6 w-6 mt-1 transform rounded-full bg-white shadow transition-transform duration-200 ${settings?.is_open ? 'translate-x-7' : 'translate-x-1'}`} />
                </button>
              </div>
            </div>

            {/* ── Prep Time ── */}
            <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-6">
              <div className="flex items-center gap-4 mb-5">
                <div className="w-12 h-12 rounded-xl bg-amber-500/15 flex items-center justify-center shrink-0">
                  <Clock className="w-6 h-6 text-amber-400" />
                </div>
                <div>
                  <p className="text-base font-semibold text-white">Estimated Wait Time</p>
                  <p className="text-sm text-zinc-500 mt-0.5">Shown to customers on the storefront</p>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <input type="number" min={1} max={120} value={prepValue} onChange={handlePrepChange}
                  className="w-24 bg-zinc-800 border border-zinc-700 rounded-lg px-3 py-2.5 text-2xl font-bold text-white text-center focus:outline-none focus:ring-2 focus:ring-brand-red [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none" />
                <span className="text-zinc-400 text-base font-medium">minutes</span>
                <div className="ml-2">
                  {prepSave === 'saving' && <Loader2 className="w-4 h-4 text-zinc-500 animate-spin" />}
                  {prepSave === 'saved'  && <Check className="w-4 h-4 text-emerald-400" />}
                  {prepSave === 'error'  && <X className="w-4 h-4 text-red-400" />}
                </div>
              </div>
              <p className="text-xs text-zinc-600 mt-3">Auto-saves · 1–120 minutes</p>
            </div>

            {/* ── VAT on receipts ── */}
            <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-6">
              <div className="flex items-center justify-between gap-6 mb-5">
                <div className="flex items-center gap-4">
                  <div className="w-12 h-12 rounded-xl bg-teal-500/15 flex items-center justify-center shrink-0">
                    <Receipt className="w-6 h-6 text-teal-400" />
                  </div>
                  <div>
                    <p id="vat-toggle-label" className="text-base font-semibold text-white">Show &lsquo;VAT included&rsquo; on customer receipts</p>
                    <p className="text-sm text-zinc-500 mt-0.5">Display only. Turn on if the business is VAT-registered. Prices are already VAT-inclusive.</p>
                  </div>
                </div>
                <button role="switch" aria-checked={!!settings?.show_vat} aria-labelledby="vat-toggle-label" onClick={handleVatToggle} disabled={vatBusy}
                  className={`relative inline-flex h-8 w-14 shrink-0 cursor-pointer rounded-full transition-colors duration-200 disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-red focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-900 ${settings?.show_vat ? 'bg-emerald-500' : 'bg-zinc-700'}`}>
                  <span className={`inline-block h-6 w-6 mt-1 transform rounded-full bg-white shadow transition-transform duration-200 ${settings?.show_vat ? 'translate-x-7' : 'translate-x-1'}`} />
                </button>
              </div>
              <div className="flex items-center gap-3">
                <label htmlFor="vat-rate" className="text-zinc-400 text-sm font-medium">VAT rate (%)</label>
                <input id="vat-rate" type="number" min={0} max={100} step={0.01} value={vatValue}
                  onChange={e => setVatValue(e.target.value)}
                  onBlur={saveVatRate}
                  onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }}
                  className="w-28 bg-zinc-800 border border-zinc-700 rounded-lg px-3 py-2.5 text-lg font-bold text-white text-center focus:outline-none focus:ring-2 focus:ring-brand-red [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none" />
              </div>
              <p className="text-xs text-zinc-600 mt-3">Saves on Enter or when you leave the field · 0–100</p>
            </div>

            {/* ── Logo ── */}
            <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-6">
              <div className="flex items-center gap-4 mb-5">
                <div className="w-12 h-12 rounded-xl bg-blue-500/15 flex items-center justify-center shrink-0">
                  <UploadCloud className="w-6 h-6 text-blue-400" />
                </div>
                <div>
                  <p className="text-base font-semibold text-white">Brand Logo</p>
                  <p className="text-sm text-zinc-500 mt-0.5">Shown in the header and receipts</p>
                </div>
              </div>
              <div className="flex items-center gap-6 mb-4">
                <div className="w-32 h-16 rounded-lg bg-zinc-800 border border-zinc-700 flex items-center justify-center overflow-hidden shrink-0">
                  <Image src={settings?.logo_url ?? '/chicken-time-logo_v1.png'} alt="Brand logo" width={128} height={64}
                    className="object-contain w-full h-full p-1" unoptimized={!!settings?.logo_url} />
                </div>
                <label className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer transition-colors ${logoUploading ? 'bg-zinc-700 text-zinc-400 cursor-not-allowed' : 'bg-zinc-800 hover:bg-zinc-700 text-white'}`}>
                  {logoUploading ? <><Loader2 className="w-4 h-4 animate-spin" /> Uploading…</> : <><UploadCloud className="w-4 h-4" /> Upload logo</>}
                  <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" disabled={logoUploading} onChange={handleLogoUpload} />
                </label>
              </div>
              {logoError && <div className="flex items-center gap-2 text-xs text-red-400"><X className="w-3.5 h-3.5 shrink-0" />{logoError}</div>}
            </div>

          </div>
        </div>
      </main>
    </div>
  )
}
