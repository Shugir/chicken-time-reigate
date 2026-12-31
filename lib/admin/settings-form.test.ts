import { describe, it, expect } from 'vitest'
import {
  buildPatch, copyDayToAll, draftFromSettings, validateDraft, DEFAULT_HOURS, type StoreSettingsRow,
} from './settings-form'

function row(over: Partial<StoreSettingsRow> = {}): StoreSettingsRow {
  return {
    id: 1, is_open: true, is_accepting_orders: true, prep_time_minutes: 25, logo_url: null,
    contact_email: 'contact@newchickentime.com', contact_phone: null, store_address: null,
    business_hours: DEFAULT_HOURS, holidays: [], email_sender_name: 'New Chicken Time',
    email_sender_address: null, show_vat: false, vat_rate: '20.00',
    maintenance_mode: false, maintenance_message: null, maintenance_eta: null,
    ...over,
  }
}

describe('settings draft', () => {
  it('an untouched draft produces no patch', () => {
    const saved = row()
    expect(buildPatch(saved, draftFromSettings(saved))).toEqual({})
  })

  it('patches only changed fields, trimming blank text to null', () => {
    const saved = row({ contact_phone: '01737 123456' })
    const d = { ...draftFromSettings(saved), contact_phone: '   ', store_address: ' 12 High St ', prep_time_minutes: '30' }
    expect(buildPatch(saved, d)).toEqual({ contact_phone: null, store_address: '12 High St', prep_time_minutes: 30 })
  })

  it('compares the VAT rate numerically and rounds to 2dp', () => {
    const saved = row()
    expect(buildPatch(saved, { ...draftFromSettings(saved), vat_rate: '20' })).toEqual({})
    expect(buildPatch(saved, { ...draftFromSettings(saved), vat_rate: '17.555' })).toEqual({ vat_rate: 17.56 })
  })

  it('includes hours only when a day changed', () => {
    const saved = row()
    const d = draftFromSettings(saved)
    const hours = { ...d.business_hours, sunday: { ...d.business_hours.sunday, enabled: false } }
    expect(buildPatch(saved, { ...d, business_hours: hours })).toEqual({ business_hours: hours })
  })

  it('rejects out-of-range prep time and VAT, and open days without times', () => {
    const d = draftFromSettings(row())
    expect(validateDraft(d)).toEqual({})
    const bad = validateDraft({
      ...d, prep_time_minutes: '0', vat_rate: '',
      business_hours: { ...d.business_hours, monday: { enabled: true, open: '', close: '22:00' } },
    })
    expect(Object.keys(bad).sort()).toEqual(['business_hours', 'prep_time_minutes', 'vat_rate'])
    expect(validateDraft({ ...d, prep_time_minutes: '12.5' }).prep_time_minutes).toBeDefined()
  })

  it('accepts overnight closes (11:00–01:00, 11:00–00:00) and rejects 11:00–11:00', () => {
    const d = draftFromSettings(row())
    const withDay = (open: string, close: string) =>
      validateDraft({ ...d, business_hours: { ...d.business_hours, friday: { enabled: true, open, close } } })
    expect(withDay('11:00', '01:00')).toEqual({})
    expect(withDay('11:00', '00:00')).toEqual({})
    expect(withDay('11:00', '11:00').business_hours).toMatch(/Friday/)
  })

  it('copies one day to the whole week without sharing objects', () => {
    const hours = copyDayToAll({ ...DEFAULT_HOURS, monday: { enabled: true, open: '10:00', close: '21:30' } }, 'monday')
    expect(hours.sunday).toEqual({ enabled: true, open: '10:00', close: '21:30' })
    expect(hours.sunday).not.toBe(hours.monday)
  })
})

describe('VAT registration number in the draft', () => {
  it('loads blank, saves trimmed, and an untouched or whitespace-only edit is not dirty', () => {
    const saved = row()
    const d = draftFromSettings(saved)
    expect(d.vat_number).toBe('')
    expect(buildPatch(saved, { ...d, vat_number: '   ' })).toEqual({})
    expect(buildPatch(saved, { ...d, vat_number: ' GB  123 456 789 ' })).toEqual({ vat_number: 'GB 123 456 789' })
  })
  it('clearing a saved number saves null; reset (fresh draft) matches saved again', () => {
    const saved = row({ vat_number: 'GB 123 456 789' })
    expect(draftFromSettings(saved).vat_number).toBe('GB 123 456 789')
    expect(buildPatch(saved, { ...draftFromSettings(saved), vat_number: '' })).toEqual({ vat_number: null })
    expect(buildPatch(saved, draftFromSettings(saved))).toEqual({})
  })
  it('rejects more than 20 characters', () => {
    const d = draftFromSettings(row())
    expect(validateDraft({ ...d, vat_number: 'GB 123 456 789' })).toEqual({})
    expect(validateDraft({ ...d, vat_number: 'X'.repeat(21) }).vat_number).toBeDefined()
  })
})
