import { describe, it, expect, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'

vi.mock('@/lib/supabase-browser', () => ({ supabase: { storage: {} } }))

import { StoreSettingsForm } from './StoreSettingsClient'
import { SaveBar } from './settings-ui'
import { DEFAULT_HOURS, type StoreSettingsRow } from '@/lib/admin/settings-form'

function row(over: Partial<StoreSettingsRow> = {}): StoreSettingsRow {
  return {
    id: 1, is_open: true, is_accepting_orders: true, prep_time_minutes: 25, logo_url: null,
    contact_email: null, contact_phone: null, store_address: null,
    business_hours: { ...DEFAULT_HOURS, sunday: { enabled: false, open: '12:00', close: '21:00' } },
    holidays: [{ date: '2026-12-25', note: 'Christmas Day' }],
    email_sender_name: null, email_sender_address: null, show_vat: false, vat_rate: '20.00',
    maintenance_mode: false, maintenance_message: null, maintenance_eta: null,
    ...over,
  }
}

const render = (over: Partial<StoreSettingsRow> = {}) => renderToStaticMarkup(<StoreSettingsForm initial={row(over)} />)

describe('StoreSettingsForm', () => {
  it('groups every setting into the four sections with a jump link each', () => {
    const html = render()
    for (const id of ['status', 'contact', 'hours', 'orders']) {
      expect(html).toContain(`id="${id}"`)
      expect(html).toContain(`href="#${id}"`)
    }
    for (const field of [
      'maintenance-message', 'maintenance-eta', 'contact-phone', 'contact-email', 'store-address',
      'prep-time', 'vat-rate', 'holiday-date', 'holiday-note',
    ]) {
      expect(html, field).toContain(`for="${field}"`)
    }
    expect(html).toContain('placeholder="contact@newchickentime.com"')
    expect(html).toContain('Copy Monday to all days')
    // Nothing sends SMTP status emails any more, so the sender fields are not offered.
    expect(html).not.toContain('for="sender-name"')
  })

  it('badges the live store state', () => {
    expect(render()).toContain('Site live')
    const html = render({ is_accepting_orders: false, maintenance_mode: true, is_open: false })
    expect(html).toContain('Orders paused')
    expect(html).toContain('Maintenance')
    expect(html).toContain('Manually closed')
  })

  it.each([
    ['both', true, 'both'], ['delivery_only', true, 'delivery_only'], ['collection_only', true, 'collection_only'],
    ['disabled', false, 'disabled'], ['both', false, 'disabled'],
  ] as const)('offers four order types and marks %s (accepting=%s) as %s', (order_mode, is_accepting_orders, checked) => {
    const radios = render({ order_mode, is_accepting_orders }).match(/<input[^>]*name="order-mode"[^>]*>/g)!
    expect(radios).toHaveLength(4)
    expect(radios.filter((r) => r.includes('checked')).map((r) => r.match(/value="(\w+)"/)![1])).toEqual([checked])
  })

  it('shows closed days and existing holiday closures', () => {
    const html = render()
    expect(html).toContain('Closed all day')
    expect(html).toContain('Christmas Day')
    expect(html).toContain('aria-label="Monday opening time"')
  })

  it('hides the save bar until something changes', () => {
    expect(render()).not.toContain('Save changes')
  })
})

describe('SaveBar', () => {
  it('offers Save and Discard while edits are unsaved', () => {
    const html = renderToStaticMarkup(<SaveBar changed={2} saving={false} justSaved={false} onSave={() => {}} onDiscard={() => {}} />)
    expect(html).toContain('Unsaved changes: 2 settings')
    expect(html).toContain('Save changes')
    expect(html).toContain('Discard')
  })

  it('confirms a save and drops the buttons', () => {
    const html = renderToStaticMarkup(<SaveBar changed={0} saving={false} justSaved onSave={() => {}} onDiscard={() => {}} />)
    expect(html).toContain('All changes saved')
    expect(html).not.toContain('Discard')
  })
})
