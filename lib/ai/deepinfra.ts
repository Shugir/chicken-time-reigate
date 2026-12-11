/**
 * Server-only DeepInfra client (OpenAI-compatible chat completions).
 * The key is read from the environment on each call and never leaves the server.
 */

export const DEEPINFRA_URL = 'https://api.deepinfra.com/v1/openai/chat/completions'
export const DEFAULT_DEEPINFRA_MODEL = 'meta-llama/Llama-3.3-70B-Instruct-Turbo'
export const DEEPINFRA_TIMEOUT_MS = 25_000
const MAX_TOKENS = 800

export function isDeepInfraConfigured(): boolean {
  return Boolean(process.env.DEEPINFRA_API_KEY?.trim())
}

export function deepInfraModel(): string {
  return process.env.DEEPINFRA_MODEL?.trim() || DEFAULT_DEEPINFRA_MODEL
}

/** Parses the model's JSON object, tolerating ```json fences and prose around it. Null when there is none. */
export function extractJson(text: unknown): Record<string, unknown> | null {
  if (typeof text !== 'string') return null
  const unfenced = text.replace(/```(?:json)?/gi, '')
  const start = unfenced.indexOf('{')
  const end = unfenced.lastIndexOf('}')
  if (start === -1 || end <= start) return null
  try {
    const parsed: unknown = JSON.parse(unfenced.slice(start, end + 1))
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null
  } catch {
    return null
  }
}

export type AiResult =
  | { ok: true; data: Record<string, unknown> }
  | { ok: false; status: number; error: string }

/** One JSON-mode completion. Never throws: every failure is a calm, user-facing message. */
export async function chatJson(system: string, user: string, maxTokens = MAX_TOKENS): Promise<AiResult> {
  const key = process.env.DEEPINFRA_API_KEY?.trim()
  if (!key) return { ok: false, status: 503, error: 'AI Assistant is not set up yet.' }

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), DEEPINFRA_TIMEOUT_MS)
  try {
    const res = await fetch(DEEPINFRA_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model: deepInfraModel(),
        messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
        max_tokens: Math.min(maxTokens, MAX_TOKENS),
        temperature: 0.7,
        response_format: { type: 'json_object' },
      }),
      signal: controller.signal,
      cache: 'no-store',
    })
    if (!res.ok) {
      console.error('DeepInfra error', res.status)
      return { ok: false, status: 502, error: 'The AI service is unavailable right now. Try again in a minute.' }
    }
    const body = (await res.json().catch(() => null)) as { choices?: Array<{ message?: { content?: unknown } }> } | null
    const data = extractJson(body?.choices?.[0]?.message?.content)
    if (!data) return { ok: false, status: 502, error: 'The AI reply could not be read. Try again.' }
    return { ok: true, data }
  } catch (err) {
    if (controller.signal.aborted) return { ok: false, status: 504, error: 'The AI took too long to reply. Try again.' }
    console.error('DeepInfra request failed', err)
    return { ok: false, status: 502, error: 'The AI service is unavailable right now. Try again in a minute.' }
  } finally {
    clearTimeout(timer)
  }
}
