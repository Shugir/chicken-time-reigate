import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { chatJson, DEEPINFRA_TIMEOUT_MS, DEEPINFRA_URL, deepInfraModel, extractJson, isDeepInfraConfigured } from './deepinfra'

const reply = (content: unknown, status = 200) =>
  new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status })

let fetchMock: ReturnType<typeof vi.fn>

beforeEach(() => {
  vi.stubEnv('DEEPINFRA_API_KEY', 'test-key')
  vi.stubEnv('DEEPINFRA_MODEL', '')
  fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('extractJson', () => {
  it('parses plain, fenced and prose-wrapped objects', () => {
    expect(extractJson('{"a":1}')).toEqual({ a: 1 })
    expect(extractJson('```json\n{"a":1}\n```')).toEqual({ a: 1 })
    expect(extractJson('Sure! Here it is: {"a":{"b":2}} hope that helps')).toEqual({ a: { b: 2 } })
  })
  it('returns null for malformed or non-object replies', () => {
    expect(extractJson('{"a":')).toBeNull()
    expect(extractJson('no json here')).toBeNull()
    expect(extractJson('[1,2]')).toBeNull()
    expect(extractJson(undefined)).toBeNull()
  })
})

describe('config', () => {
  it('is unconfigured without a key and defaults the model', () => {
    vi.stubEnv('DEEPINFRA_API_KEY', '  ')
    expect(isDeepInfraConfigured()).toBe(false)
    expect(deepInfraModel()).toBe('meta-llama/Llama-3.3-70B-Instruct-Turbo')
    vi.stubEnv('DEEPINFRA_MODEL', 'x/y')
    expect(deepInfraModel()).toBe('x/y')
  })
})

describe('chatJson', () => {
  it('refuses calmly without a key and never calls fetch', async () => {
    vi.stubEnv('DEEPINFRA_API_KEY', '')
    expect(await chatJson('s', 'u')).toEqual({ ok: false, status: 503, error: 'AI Assistant is not set up yet.' })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('posts to DeepInfra with the key server-side and caps max_tokens at 800', async () => {
    fetchMock.mockResolvedValue(reply('{"caption":"hi"}'))
    expect(await chatJson('sys', 'usr', 5000)).toEqual({ ok: true, data: { caption: 'hi' } })
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe(DEEPINFRA_URL)
    expect(init.headers.Authorization).toBe('Bearer test-key')
    const body = JSON.parse(init.body)
    expect(body.max_tokens).toBe(800)
    expect(body.messages).toEqual([{ role: 'system', content: 'sys' }, { role: 'user', content: 'usr' }])
  })

  it('recovers a fenced reply and reports a malformed one', async () => {
    fetchMock.mockResolvedValueOnce(reply('```json\n{"a":1}\n```'))
    expect(await chatJson('s', 'u')).toEqual({ ok: true, data: { a: 1 } })
    fetchMock.mockResolvedValueOnce(reply('{broken'))
    expect(await chatJson('s', 'u')).toMatchObject({ ok: false, status: 502 })
    fetchMock.mockResolvedValueOnce(new Response('not json', { status: 200 }))
    expect(await chatJson('s', 'u')).toMatchObject({ ok: false, status: 502 })
  })

  it('maps an upstream error status to 502', async () => {
    fetchMock.mockResolvedValue(reply('{}', 429))
    expect(await chatJson('s', 'u')).toMatchObject({ ok: false, status: 502 })
  })

  it('aborts after 25 seconds with a 504', async () => {
    vi.useFakeTimers()
    fetchMock.mockImplementation((_url: string, init: RequestInit) => new Promise((_, reject) => {
      init.signal!.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
    }))
    const pending = chatJson('s', 'u')
    await vi.advanceTimersByTimeAsync(DEEPINFRA_TIMEOUT_MS)
    expect(await pending).toEqual({ ok: false, status: 504, error: 'The AI took too long to reply. Try again.' })
  })
})
