/**
 * Validation for the three maintenance columns on `store_settings`.
 *
 * Kept apart from the PATCH handler so the trim/limit rules can be unit-tested,
 * and so the settings page and the route agree on what "blank" means.
 */

export const MAINTENANCE_MESSAGE_MAX = 400
export const MAINTENANCE_ETA_MAX = 60

export type MaintenanceFields = {
  maintenance_mode?: boolean
  maintenance_message?: string | null
  maintenance_eta?: string | null
}

export type MaintenanceValidation =
  | { ok: true; patch: MaintenanceFields }
  | { ok: false; error: string }

/** Trim, collapse blank to null, and reject anything over the limit. */
function cleanText(value: unknown, max: number, label: string): { ok: true; value: string | null } | { ok: false; error: string } {
  if (value === null || value === undefined) return { ok: true, value: null }
  if (typeof value !== 'string') return { ok: false, error: `Invalid ${label}` }
  const trimmed = value.trim()
  if (trimmed.length === 0) return { ok: true, value: null }
  if (trimmed.length > max) return { ok: false, error: `${label} must be ${max} characters or fewer` }
  return { ok: true, value: trimmed }
}

/**
 * Returns only the maintenance keys present in `body`. A body without any of them is
 * valid and yields an empty patch, so callers can keep their own "nothing to save" rule.
 */
export function validateMaintenanceFields(body: Record<string, unknown>): MaintenanceValidation {
  const patch: MaintenanceFields = {}

  if ('maintenance_mode' in body) {
    if (typeof body.maintenance_mode !== 'boolean') {
      return { ok: false, error: 'Invalid maintenance setting' }
    }
    patch.maintenance_mode = body.maintenance_mode
  }

  if ('maintenance_message' in body) {
    const result = cleanText(body.maintenance_message, MAINTENANCE_MESSAGE_MAX, 'maintenance message')
    if (!result.ok) return result
    patch.maintenance_message = result.value
  }

  if ('maintenance_eta' in body) {
    const result = cleanText(body.maintenance_eta, MAINTENANCE_ETA_MAX, 'estimated return time')
    if (!result.ok) return result
    patch.maintenance_eta = result.value
  }

  return { ok: true, patch }
}

export const MAINTENANCE_KEYS = ['maintenance_mode', 'maintenance_message', 'maintenance_eta'] as const
