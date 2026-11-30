/**
 * Local Supabase storage is served from 127.0.0.1, which `next/image` refuses to
 * optimise (its private-IP SSRF guard returns 400), so every local image in a
 * `next/image` slot renders as a broken placeholder under `next start`.
 *
 * Components use this to decide whether an image may go through the optimiser.
 * A local or private host is rendered with a plain <img> instead.
 */
const PRIVATE_HOST = /^(localhost|127\.\d+\.\d+\.\d+|0\.0\.0\.0|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)$/i

export function isPrivateImageUrl(url: string | null | undefined): boolean {
  if (!url) return false
  try {
    return PRIVATE_HOST.test(new URL(url).hostname)
  } catch {
    // A relative path is served by this app, so the optimiser handles it fine.
    return false
  }
}
