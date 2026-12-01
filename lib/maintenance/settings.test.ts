import { describe, it, expect } from 'vitest'
import {
  validateMaintenanceFields,
  MAINTENANCE_MESSAGE_MAX,
  MAINTENANCE_ETA_MAX,
} from './settings'

describe('validateMaintenanceFields', () => {
  it('accepts a full patch', () => {
    expect(validateMaintenanceFields({
      maintenance_mode: true,
      maintenance_message: 'Back shortly',
      maintenance_eta: 'Back at 6pm',
    })).toEqual({
      ok: true,
      patch: { maintenance_mode: true, maintenance_message: 'Back shortly', maintenance_eta: 'Back at 6pm' },
    })
  })

  it('returns only the keys present', () => {
    expect(validateMaintenanceFields({ maintenance_mode: false }))
      .toEqual({ ok: true, patch: { maintenance_mode: false } })
    expect(validateMaintenanceFields({}))
      .toEqual({ ok: true, patch: {} })
  })

  it('rejects a non-boolean mode', () => {
    expect(validateMaintenanceFields({ maintenance_mode: 'true' }))
      .toEqual({ ok: false, error: 'Invalid maintenance setting' })
  })

  it('trims surrounding whitespace', () => {
    const result = validateMaintenanceFields({ maintenance_message: '  Back soon  ', maintenance_eta: '  6pm  ' })
    expect(result).toEqual({ ok: true, patch: { maintenance_message: 'Back soon', maintenance_eta: '6pm' } })
  })

  it('collapses an all-whitespace message to null', () => {
    expect(validateMaintenanceFields({ maintenance_message: '   ' }))
      .toEqual({ ok: true, patch: { maintenance_message: null } })
  })

  it('accepts an explicit null to clear a field', () => {
    expect(validateMaintenanceFields({ maintenance_eta: null }))
      .toEqual({ ok: true, patch: { maintenance_eta: null } })
  })

  it(`rejects a message over ${MAINTENANCE_MESSAGE_MAX} characters`, () => {
    const result = validateMaintenanceFields({ maintenance_message: 'x'.repeat(MAINTENANCE_MESSAGE_MAX + 1) })
    expect(result).toEqual({ ok: false, error: `maintenance message must be ${MAINTENANCE_MESSAGE_MAX} characters or fewer` })
  })

  it('accepts a message exactly at the limit', () => {
    const message = 'x'.repeat(MAINTENANCE_MESSAGE_MAX)
    expect(validateMaintenanceFields({ maintenance_message: message }))
      .toEqual({ ok: true, patch: { maintenance_message: message } })
  })

  it(`rejects an ETA over ${MAINTENANCE_ETA_MAX} characters`, () => {
    const result = validateMaintenanceFields({ maintenance_eta: 'x'.repeat(MAINTENANCE_ETA_MAX + 1) })
    expect(result).toEqual({ ok: false, error: `estimated return time must be ${MAINTENANCE_ETA_MAX} characters or fewer` })
  })

  it('rejects a non-string message', () => {
    expect(validateMaintenanceFields({ maintenance_message: 42 }))
      .toEqual({ ok: false, error: 'Invalid maintenance message' })
  })

  it('rejects everything when one field is bad', () => {
    const result = validateMaintenanceFields({ maintenance_mode: true, maintenance_eta: 5 })
    expect(result.ok).toBe(false)
  })
})
