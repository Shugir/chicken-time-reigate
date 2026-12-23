import type { OrderMode } from '@/lib/order-mode'
import { DAYS, validateBusinessHours, type BusinessHours, type DayKey, type Holiday } from '@/lib/store-status'
import { MAINTENANCE_ETA_MAX, MAINTENANCE_MESSAGE_MAX } from '@/lib/maintenance/settings'
import { VAT_NUMBER_MAX, cleanVatNumber } from '@/lib/vat'

/** A `store_settings` row as GET /api/admin/store-settings returns it. */
export interface StoreSettingsRow {
  id:                   number
  is_open:              boolean
  is_accepting_orders:  boolean
  order_mode?:          OrderMode
  prep_time_minutes:    number
  logo_url:             string | null
  contact_email:        string | null
  contact_phone:        string | null
  store_address:        string | null
  business_hours:       BusinessHours | null
  holidays:             Holiday[] | null
  email_sender_name:    string | null
  email_sender_address: string | null
  show_vat:             boolean
  vat_rate:             number | string  // Postgres numeric arrives as a string ("20.00")
  vat_number?:          string | null
  maintenance_mode:     boolean
  maintenance_message:  string | null
  maintenance_eta:      string | null
}

export const DEFAULT_HOURS: BusinessHours = {
  monday:    { enabled: true, open: '11:00', close: '22:00' },
  tuesday:   { enabled: true, open: '11:00', close: '22:00' },
  wednesday: { enabled: true, open: '11:00', close: '22:00' },
  thursday:  { enabled: true, open: '11:00', close: '22:00' },
  friday:    { enabled: true, open: '11:00', close: '23:00' },
  saturday:  { enabled: true, open: '11:00', close: '23:00' },
  sunday:    { enabled: true, open: '12:00', close: '21:00' },
}

/**
 * The fields edited as a form and saved together from the Save bar. Switches, the logo
 * and holiday dates apply the moment they are used, so they are not part of the draft.
 * Numbers stay strings while typed so a half-typed value is not coerced.
 */
export interface SettingsDraft {
  contact_phone:        string
  contact_email:        string
  store_address:        string
  email_sender_name:    string
  email_sender_address: string
  maintenance_message:  string
  maintenance_eta:      string
  prep_time_minutes:    string
  vat_rate:             string
  vat_number:           string
  business_hours:       BusinessHours
}

export type DraftErrors = Partial<Record<keyof SettingsDraft, string>>

export function draftFromSettings(s: StoreSettingsRow): SettingsDraft {
  return {
    contact_phone:        s.contact_phone ?? '',
    contact_email:        s.contact_email ?? '',
    store_address:        s.store_address ?? '',
    email_sender_name:    s.email_sender_name ?? '',
    email_sender_address: s.email_sender_address ?? '',
    maintenance_message:  s.maintenance_message ?? '',
    maintenance_eta:      s.maintenance_eta ?? '',
    prep_time_minutes:    String(s.prep_time_minutes),
    vat_rate:             String(Number(s.vat_rate ?? 20)),
    vat_number:           s.vat_number ?? '',
    business_hours:       s.business_hours ?? DEFAULT_HOURS,
  }
}

/** Same limits the old auto-save and the PATCH route enforce. */
export function validateDraft(d: SettingsDraft): DraftErrors {
  const errors: DraftErrors = {}
  const prep = Number(d.prep_time_minutes)
  if (!Number.isInteger(prep) || prep < 1 || prep > 120) errors.prep_time_minutes = 'Enter whole minutes from 1 to 120'
  const vat = Number(d.vat_rate)
  if (d.vat_rate.trim() === '' || !Number.isFinite(vat) || vat < 0 || vat > 100) errors.vat_rate = 'Enter a rate from 0 to 100'
  if (cleanVatNumber(d.vat_number).length > VAT_NUMBER_MAX) errors.vat_number = `Keep it to ${VAT_NUMBER_MAX} characters`
  if (d.maintenance_message.trim().length > MAINTENANCE_MESSAGE_MAX) {
    errors.maintenance_message = `Keep it to ${MAINTENANCE_MESSAGE_MAX} characters`
  }
  if (d.maintenance_eta.trim().length > MAINTENANCE_ETA_MAX) errors.maintenance_eta = `Keep it to ${MAINTENANCE_ETA_MAX} characters`
  // Closing before opening is allowed: the shop closes after midnight.
  const hoursError = validateBusinessHours(d.business_hours)
  if (hoursError) errors.business_hours = hoursError
  return errors
}

const TEXT_FIELDS = [
  'contact_phone', 'contact_email', 'store_address',
  'email_sender_name', 'email_sender_address',
  'maintenance_message', 'maintenance_eta',
] as const

/** Only the columns the draft changed, in the shape the PATCH route accepts. Blank text saves as null. */
export function buildPatch(saved: StoreSettingsRow, d: SettingsDraft): Record<string, unknown> {
  const patch: Record<string, unknown> = {}
  for (const field of TEXT_FIELDS) {
    const next = d[field].trim() || null
    if (next !== (saved[field] ?? null)) patch[field] = next
  }
  const prep = Number(d.prep_time_minutes)
  if (prep !== saved.prep_time_minutes) patch.prep_time_minutes = prep
  const vat = Math.round(Number(d.vat_rate) * 100) / 100
  if (vat !== Number(saved.vat_rate)) patch.vat_rate = vat
  const vatNumber = cleanVatNumber(d.vat_number) || null
  if (vatNumber !== (saved.vat_number ?? null)) patch.vat_number = vatNumber
  if (JSON.stringify(d.business_hours) !== JSON.stringify(saved.business_hours ?? DEFAULT_HOURS)) {
    patch.business_hours = d.business_hours
  }
  return patch
}

/** Give every day the chosen day's open/closed state and times. */
export function copyDayToAll(hours: BusinessHours, from: DayKey): BusinessHours {
  const source = hours[from]
  return Object.fromEntries(DAYS.map((day) => [day, { ...source }])) as BusinessHours
}
