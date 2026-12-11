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

/** Shown whether or not the email has an account, so the form cannot be used to probe for accounts. */
export const RESET_SENT_MESSAGE =
  'If an account exists for that email, we have sent a link to reset your password. Check your inbox and spam folder.'
