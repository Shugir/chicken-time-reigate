import { describe, it, expect } from 'vitest'
import {
  checkStoreStatus, groupHours, openShiftAt, validateBusinessHours,
  type BusinessHours, type DayHours,
} from './store-status'

const day = (open: string, close: string, enabled = true): DayHours => ({ enabled, open, close })

/** The real shop: Mon–Thu 11–22, Fri–Sat 11–01 (next morning), Sun 12–22. */
const SHOP: BusinessHours = {
  monday: day('11:00', '22:00'), tuesday: day('11:00', '22:00'),
  wednesday: day('11:00', '22:00'), thursday: day('11:00', '22:00'),
  friday: day('11:00', '01:00'), saturday: day('11:00', '01:00'),
  sunday: day('12:00', '22:00'),
}

// Dec 2026 is GMT (UTC+0): Thu 10, Fri 11, Sat 12, Sun 13.
// Jun 2026 is BST (UTC+1): Thu 11, Fri 12, Sat 13, Sun 14.
const gmt = (iso: string) => new Date(`${iso}Z`)
const bst = (iso: string) => new Date(new Date(`${iso}Z`).getTime() - 60 * 60 * 1000)

const at = (hours: BusinessHours, when: Date) => checkStoreStatus(true, hours, null, when)

describe('overnight opening hours (Europe/London)', () => {
  for (const [zone, t] of [['GMT', gmt], ['BST', bst]] as const) {
    const thu = zone === 'GMT' ? '2026-12-10' : '2026-06-11'
    const sat = zone === 'GMT' ? '2026-12-12' : '2026-06-13'
    const sun = zone === 'GMT' ? '2026-12-13' : '2026-06-14'

    describe(zone, () => {
      it('Thu 23:26 with Thu 11:00–01:00 is open until 01:00', () => {
        const s = at({ ...SHOP, thursday: day('11:00', '01:00') }, t(`${thu}T23:26:00`))
        expect(s).toMatchObject({ isOpen: true, openUntil: '01:00' })
      })

      it("Sat 00:30 is open on Friday's shift until 01:00", () => {
        expect(at(SHOP, t(`${sat}T00:30:00`))).toMatchObject({ isOpen: true, openUntil: '01:00' })
        expect(openShiftAt(SHOP, t(`${sat}T00:30:00`))?.day).toBe('friday')
      })

      it("Sun 00:30 is open on Saturday's spillover, not closed until 12:00", () => {
        expect(at(SHOP, t(`${sun}T00:30:00`))).toMatchObject({ isOpen: true, openUntil: '01:00', closedUntil: null })
      })

      it('Sun 01:00 and 01:01 are closed, opening today at 12:00', () => {
        for (const time of ['01:00', '01:01']) {
          expect(at(SHOP, t(`${sun}T${time}:00`))).toMatchObject({
            isOpen: false, openUntil: null, closedUntil: 'Opening today at 12:00',
          })
        }
      })

      it('Sun 00:30 is closed when Saturday is marked closed', () => {
        const s = at({ ...SHOP, saturday: day('11:00', '01:00', false) }, t(`${sun}T00:30:00`))
        expect(s).toMatchObject({ isOpen: false, closedUntil: 'Opening today at 12:00' })
      })

      it('midnight close (11:00–00:00) is open at 23:30 and closed at 00:01', () => {
        const hours = { ...SHOP, thursday: day('11:00', '00:00'), friday: day('11:00', '00:00') }
        expect(at(hours, t(`${thu}T23:30:00`))).toMatchObject({ isOpen: true, openUntil: '00:00' })
        const fri0001 = zone === 'GMT' ? '2026-12-11T00:01:00' : '2026-06-12T00:01:00'
        expect(at(hours, t(fri0001))).toMatchObject({ isOpen: false, closedUntil: 'Opening today at 11:00' })
      })

      it('a normal day is open inside its hours and closed after', () => {
        expect(at(SHOP, t(`${thu}T21:59:00`)).isOpen).toBe(true)
        expect(at(SHOP, t(`${thu}T22:00:00`))).toMatchObject({ isOpen: false, closedUntil: 'Opening Friday at 11:00' })
      })
    })
  }

  it('a holiday on the overnight day closes both its evening and its spillover', () => {
    const holidays = [{ date: '2026-12-12', note: 'Staff party' }]
    expect(checkStoreStatus(true, SHOP, holidays, gmt('2026-12-12T20:00:00'))).toMatchObject({
      isOpen: false, reason: 'Closed: Staff party',
    })
    expect(checkStoreStatus(true, SHOP, holidays, gmt('2026-12-13T00:30:00')).isOpen).toBe(false)
  })

  it('the kill switch always wins', () => {
    expect(checkStoreStatus(false, SHOP, null, gmt('2026-12-12T20:00:00')).isOpen).toBe(false)
  })
})

describe('validateBusinessHours', () => {
  it('accepts overnight and midnight closes', () => {
    expect(validateBusinessHours(SHOP)).toBeNull()
    expect(validateBusinessHours({ ...SHOP, monday: day('11:00', '00:00') })).toBeNull()
  })

  it('rejects an open day that opens and closes at the same time', () => {
    expect(validateBusinessHours({ ...SHOP, monday: day('11:00', '11:00') })).toMatch(/Monday/)
    expect(validateBusinessHours({ ...SHOP, monday: day('11:00', '11:00', false) })).toBeNull()
  })

  it('rejects missing or malformed times on open days', () => {
    expect(validateBusinessHours({ ...SHOP, monday: day('', '22:00') })).not.toBeNull()
    expect(validateBusinessHours({ ...SHOP, monday: day('25:00', '22:00') })).not.toBeNull()
    expect(validateBusinessHours('nope')).not.toBeNull()
  })
})

describe('groupHours', () => {
  it('groups consecutive identical days', () => {
    expect(groupHours(SHOP)).toEqual([
      { label: 'Mon–Thu', time: '11:00–22:00' },
      { label: 'Fri–Sat', time: '11:00–01:00' },
      { label: 'Sun', time: '12:00–22:00' },
    ])
  })

  it('omits closed days and does not group across them', () => {
    const hours = { ...SHOP, wednesday: day('11:00', '22:00', false) }
    expect(groupHours(hours).map((r) => r.label)).toEqual(['Mon–Tue', 'Thu', 'Fri–Sat', 'Sun'])
  })

  it('returns nothing when hours are blank', () => {
    expect(groupHours(null)).toEqual([])
    const closed = Object.fromEntries(Object.keys(SHOP).map((k) => [k, day('', '', false)])) as BusinessHours
    expect(groupHours(closed)).toEqual([])
  })
})
