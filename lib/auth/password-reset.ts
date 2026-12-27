// Shared rules for the /forgot-password → email link → /reset-password flow.

/** Same minimum the sign-up form enforces. */
export const MIN_PASSWORD_LENGTH = 8

export function newPasswordProblem(password: string, confirm: string): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) return `Use at least ${MIN_PASSWORD_LENGTH} characters.`
  if (password !== confirm) return 'Passwords do not match.'
  return null
}

/** Where the reset email sends the user. Must be on the Supabase Site URL host to be accepted. */
export function resetRedirectUrl(origin: string): string {
  return `${origin}/reset-password`
}

/**
 * A reset email that staff send comes back with the session after the # (the shop's own form uses ?code instead,
 * which only works in the browser that asked for it). Null when there is nothing after the #.
 */
export function recoveryFromHash(hash: string): { access_token: string; refresh_token: string } | 'invalid' | null {
  const params = new URLSearchParams(hash.replace(/^#/, ''))
  if (params.has('error') || params.has('error_code')) return 'invalid'
  const [access_token, refresh_token] = [params.get('access_token'), params.get('refresh_token')]
  if (!access_token && !refresh_token) return null
  return access_token && refresh_token && params.get('type') === 'recovery' ? { access_token, refresh_token } : 'invalid'
}

/** Shown whether or not the email has an account, so the form cannot be used to probe for accounts. */
export const RESET_SENT_MESSAGE =
  'If an account exists for that email, we have sent a link to reset your password. Check your inbox and spam folder.'
