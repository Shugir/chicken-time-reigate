// The checkout's one-shot autofill rule, pure so "never clobber what they typed" is
// testable without a browser. Each field is decided on its own: the name may be empty
// (fill it) while the phone is half-typed (leave it).

export interface AutofillTargets {
  customerName: string
  customerPhone: string
  customerEmail: string
  postcode: string
  addressLine1: string
  city: string
  county: string
  customerNotes: string
}

export interface AutofillSource {
  contact: { full_name?: string | null; phone?: string | null; email?: string | null } | null
  address: {
    address_line1?: string | null
    city?: string | null
    county?: string | null
    postcode?: string | null
    delivery_notes?: string | null
    /** The address's own recipient, when it has one (a work reception, say). */
    recipient_name?: string | null
    phone?: string | null
  } | null
}

/** A field only takes the saved value when the customer has not started writing in it. */
const shouldFill = (current: string) => current.trim().length === 0
const saved = (value: string | null | undefined): string | null => {
  const trimmed = value?.trim()
  return trimmed ? trimmed : null
}

/**
 * The patch the checkout applies when the saved details arrive. Returning only the
 * fields to change means an untouched field keeps whatever the customer typed.
 */
export function autofillFields(current: AutofillTargets, source: AutofillSource): Partial<AutofillTargets> {
  const patch: Partial<AutofillTargets> = {}
  const fill = <K extends keyof AutofillTargets>(field: K, value: string | null | undefined) => {
    const next = saved(value)
    if (next && shouldFill(current[field])) patch[field] = next as AutofillTargets[K]
  }

  // A saved address that names its own recipient wins for the name and phone; anything it
  // does not name falls back to the account contact.
  fill('customerName', source.address?.recipient_name ?? source.contact?.full_name)
  fill('customerPhone', source.address?.phone ?? source.contact?.phone)
  fill('customerEmail', source.contact?.email)

  fill('postcode', source.address?.postcode)
  fill('addressLine1', source.address?.address_line1)
  fill('city', source.address?.city)
  fill('county', source.address?.county)
  fill('customerNotes', source.address?.delivery_notes)

  return patch
}

/**
 * The name and phone to show after the customer deliberately picks a saved address.
 *
 * Unlike the one-shot autofill this *replaces* what is in the fields: switching to Work
 * while "Jane" is typed should show Work's recipient, or the account contact when Work
 * names nobody.
 */
export function selectAddressContact(
  contact: { full_name?: string | null; phone?: string | null; email?: string | null } | null,
  address: { recipient_name?: string | null; phone?: string | null } | null,
): { customerName: string; customerPhone: string } {
  return {
    customerName: saved(address?.recipient_name) ?? saved(contact?.full_name) ?? '',
    customerPhone: saved(address?.phone) ?? saved(contact?.phone) ?? '',
  }
}
