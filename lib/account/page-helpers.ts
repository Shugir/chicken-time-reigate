// Small pure helpers for the account hub. Kept out of the components so they can
// be tested without a browser.

/**
 * The first name to address someone by, or null when nothing name-like exists.
 *
 * A sign-up email local-part is not a name: `e2e-account-hub`, `user1234` and
 * `a.b.c` all look like account handles, so printing them back reads as noise.
 * Only a short, single-word, letters-and-apostrophes local part is used.
 */
export function greetingName(
  profileName: string | null | undefined,
  email: string | null | undefined,
): string | null {
  const fromName = profileName?.trim().split(/\s+/)[0]
  if (fromName) return fromName

  const local = email?.split('@')[0]?.trim()
  if (!local) return null
  return /^[a-z][a-z'-]{1,19}$/i.test(local) ? local : null
}
