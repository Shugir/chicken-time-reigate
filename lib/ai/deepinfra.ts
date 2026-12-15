/**
 * Server-only DeepInfra client (OpenAI-compatible chat completions).
 * The key is read from the environment on each call and never leaves the server.
 */

export const DEEPINFRA_URL = 'https://api.deepinfra.com/v1/openai/chat/completions'
export const DEFAULT_DEEPINFRA_MODEL = 'meta-llama/Llama-3.3-70B-Instruct-Turbo'
export const DEEPINFRA_IMAGE_URL = 'https://api.deepinfra.com/v1/openai/images/generations'
export const DEEPINFRA_TIMEOUT_MS = 25_000
export const DEEPINFRA_IMAGE_TIMEOUT_MS = 35_000
const MAX_TOKENS = 800
/** Hard ceiling for any caller; the campaign pack (six platforms) needs more than the default. */
const MAX_TOKENS_CEILING = 2000

export function isDeepInfraConfigured(): boolean {
  return Boolean(process.env.DEEPINFRA_API_KEY?.trim())
}

export function deepInfraModel(): string {
  return process.env.DEEPINFRA_MODEL?.trim() || DEFAULT_DEEPINFRA_MODEL
}

/** Text models staff may pick. The env default always leads and is always allowed. */
export const EXTRA_TEXT_MODELS = ['deepseek-ai/DeepSeek-V3', 'Qwen/Qwen2.5-72B-Instruct'] as const

export function textModels(): string[] {
  return [...new Set([deepInfraModel(), DEFAULT_DEEPINFRA_MODEL, ...EXTRA_TEXT_MODELS])]
}

/**
 * FLUX models on DeepInfra's OpenAI images endpoint. Schnell is the cheap, fast default.
 * ponytail: FLUX-1.1-pro is not listed in DeepInfra's current docs; DeepInfra answers 4xx (502 here) if it is retired.
 */
export const DEFAULT_IMAGE_MODEL = 'black-forest-labs/FLUX-1-schnell'
export const EXTRA_IMAGE_MODELS = ['black-forest-labs/FLUX-1.1-pro', 'black-forest-labs/FLUX-2-pro'] as const

export function imageModels(): string[] {
  return [...new Set([process.env.DEEPINFRA_IMAGE_MODEL?.trim() || DEFAULT_IMAGE_MODEL, DEFAULT_IMAGE_MODEL, ...EXTRA_IMAGE_MODELS])]
}

/** The requested model when allow-listed, the default when none was asked for, else null (reject). */
function pick(requested: unknown, allowed: string[]): string | null {
  if (requested === undefined || requested === null || requested === '') return allowed[0]
  return typeof requested === 'string' && allowed.includes(requested) ? requested : null
}
export const resolveTextModel = (requested: unknown) => pick(requested, textModels())
export const resolveImageModel = (requested: unknown) => pick(requested, imageModels())

export const IMAGE_SIZES = { og: '1216x640', square: '1024x1024', story: '768x1344' } as const
export type ImageAspect = keyof typeof IMAGE_SIZES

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
export async function chatJson(system: string, user: string, maxTokens = MAX_TOKENS, model = deepInfraModel(), timeoutMs = DEEPINFRA_TIMEOUT_MS): Promise<AiResult> {
  const key = process.env.DEEPINFRA_API_KEY?.trim()
  if (!key) return { ok: false, status: 503, error: 'AI Assistant is not set up yet.' }

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetch(DEEPINFRA_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model,
        messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
        max_tokens: Math.min(maxTokens, MAX_TOKENS_CEILING),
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

export type ImageResult =
  | { ok: true; bytes: Uint8Array; contentType: string }
  | { ok: false; status: number; error: string }

const IMAGE_DOWN = 'Image generation is unavailable right now. Try again in a minute.'

/**
 * One FLUX image. Reads data[0].b64_json, or downloads data[0].url when only a link comes back.
 * Never throws; 503 without a key, 504 after 35 seconds, 502 for anything else.
 */
export async function generateImage(prompt: string, model: string, aspect: ImageAspect): Promise<ImageResult> {
  const key = process.env.DEEPINFRA_API_KEY?.trim()
  if (!key) return { ok: false, status: 503, error: 'AI Assistant is not set up yet.' }

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), DEEPINFRA_IMAGE_TIMEOUT_MS)
  try {
    const res = await fetch(DEEPINFRA_IMAGE_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({ model, prompt, n: 1, size: IMAGE_SIZES[aspect], response_format: 'b64_json' }),
      signal: controller.signal,
      cache: 'no-store',
    })
    if (!res.ok) {
      console.error('DeepInfra image error', res.status)
      return { ok: false, status: 502, error: IMAGE_DOWN }
    }
    const body = (await res.json().catch(() => null)) as { data?: Array<{ b64_json?: unknown; url?: unknown }> } | null
    const first = body?.data?.[0]
    if (typeof first?.b64_json === 'string' && first.b64_json) {
      const b64 = first.b64_json.replace(/^data:image\/\w+;base64,/, '')
      return { ok: true, bytes: new Uint8Array(Buffer.from(b64, 'base64')), contentType: 'image/png' }
    }
    if (typeof first?.url === 'string' && first.url.startsWith('https://')) {
      const img = await fetch(first.url, { signal: controller.signal, cache: 'no-store' })
      const type = img.headers.get('content-type') ?? ''
      if (img.ok && type.startsWith('image/')) {
        return { ok: true, bytes: new Uint8Array(await img.arrayBuffer()), contentType: type.split(';')[0] }
      }
    }
    return { ok: false, status: 502, error: 'The image could not be read. Try again.' }
  } catch (err) {
    if (controller.signal.aborted) return { ok: false, status: 504, error: 'The image took too long. Try again.' }
    console.error('DeepInfra image request failed', err)
    return { ok: false, status: 502, error: IMAGE_DOWN }
  } finally {
    clearTimeout(timer)
  }
}
