// Who the food is for and what number to call, resolved from every place the answer
// might already be.
//
// Name and phone were blank at checkout for a customer whose name was on file, because
// the endpoint read `profiles` alone. `profiles.phone` is very often null (nothing ever
// wrote it), the sign-up metadata carries the name, and an older order carries the last
// phone the customer typed. Each field therefore walks a chain and takes the first value
// that actually exists.

export interface ContactSources {
  profile: { full_name?: string | null; phone?: string | null } | null
  /** auth.users.raw_user_meta_data: what sign-up recorded. */
  metadata: { full_name?: unknown; name?: unknown; phone?: unknown } | null
  lastOrder: { customer_name?: string | null; customer_phone?: string | null } | null
  email: string | null
}

export interface ResolvedContact {
  full_name: string | null
  phone: string | null
  email: string | null
}

/** A usable string, or null: whitespace is never an answer. */
const str = (value: unknown): string | null => {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : null
}

const firstOf = (...values: unknown[]): string | null => {
  for (const value of values) {
    const found = str(value)
    if (found) return found
  }
  return null
}

/**
 * Order of authority: what the customer last confirmed on their profile, then what
 * sign-up collected, then what their most recent order was actually placed with.
 */
export function resolveContact(sources: ContactSources): ResolvedContact {
  return {
    full_name: firstOf(
      sources.profile?.full_name,
      sources.metadata?.full_name,
      sources.metadata?.name,
      sources.lastOrder?.customer_name,
    ),
    phone: firstOf(
      sources.profile?.phone,
      sources.metadata?.phone,
      sources.lastOrder?.customer_phone,
    ),
    email: str(sources.email),
  }
}

/**
 * What to put in the checkout's name and phone when a particular saved address is the
 * one selected: the address's own recipient wins, and anything it does not name falls
 * back to the account contact. Returns blanks rather than nulls because these feed
 * controlled inputs.
 */
export function resolveAddressContact(
  contact: ResolvedContact,
  address: { recipient_name?: string | null; phone?: string | null } | null | undefined,
): { full_name: string; phone: string } {
  return {
    full_name: str(address?.recipient_name) ?? str(contact.full_name) ?? '',
    phone: str(address?.phone) ?? str(contact.phone) ?? '',
  }
}
