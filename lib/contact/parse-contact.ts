import type { ContactMessage } from '@/lib/email'

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const LIMITS = { name: 100, email: 200, subject: 100, message: 5000 } as const

/** Validates a /contact submission at the trust boundary. */
export function parseContactMessage(
  body: unknown,
): { ok: true; message: ContactMessage } | { ok: false; error: string } {
  if (!body || typeof body !== 'object') return { ok: false, error: 'Invalid request' }
  const raw = body as Record<string, unknown>
  const message = {} as ContactMessage
  for (const field of Object.keys(LIMITS) as Array<keyof typeof LIMITS>) {
    const value = typeof raw[field] === 'string' ? (raw[field] as string).trim() : ''
    if (!value) return { ok: false, error: `Please fill in your ${field}.` }
    if (value.length > LIMITS[field]) return { ok: false, error: `Your ${field} is too long.` }
    message[field] = value
  }
  // The address becomes the Reply-To header: one plain address, no header injection.
  if (!EMAIL_RE.test(message.email)) return { ok: false, error: 'Please enter a valid email address.' }
  if (/[\r\n]/.test(message.name + message.subject)) return { ok: false, error: 'Invalid request' }
  return { ok: true, message }
}
