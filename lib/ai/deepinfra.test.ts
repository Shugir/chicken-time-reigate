import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import {
  chatJson, DEEPINFRA_IMAGE_TIMEOUT_MS, DEEPINFRA_IMAGE_URL, DEEPINFRA_TIMEOUT_MS, DEEPINFRA_URL, deepInfraModel, extractJson,
  generateImage, imageModels, isDeepInfraConfigured, resolveImageModel, resolveTextModel, textModels,
} from './deepinfra'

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

  it('posts to DeepInfra with the key server-side; 800 tokens by default, never above 2000', async () => {
    fetchMock.mockImplementation(async () => reply('{"caption":"hi"}'))
    expect(await chatJson('sys', 'usr')).toEqual({ ok: true, data: { caption: 'hi' } })
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).max_tokens).toBe(800)
    expect(await chatJson('sys', 'usr', 5000, 'Qwen/Qwen2.5-72B-Instruct')).toEqual({ ok: true, data: { caption: 'hi' } })
    const [url, init] = fetchMock.mock.calls[1]
    expect(url).toBe(DEEPINFRA_URL)
    expect(init.headers.Authorization).toBe('Bearer test-key')
    const body = JSON.parse(init.body)
    expect(body.max_tokens).toBe(2000)
    expect(body.model).toBe('Qwen/Qwen2.5-72B-Instruct')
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

describe('model allow-lists', () => {
  it('offers the env default first plus the fixed text models', () => {
    expect(textModels()).toEqual(['meta-llama/Llama-3.3-70B-Instruct-Turbo', 'deepseek-ai/DeepSeek-V3', 'Qwen/Qwen2.5-72B-Instruct'])
    vi.stubEnv('DEEPINFRA_MODEL', 'custom/model')
    expect(textModels()[0]).toBe('custom/model')
    expect(resolveTextModel(undefined)).toBe('custom/model')
  })

  it('accepts only allow-listed text models', () => {
    expect(resolveTextModel('deepseek-ai/DeepSeek-V3')).toBe('deepseek-ai/DeepSeek-V3')
    expect(resolveTextModel('')).toBe('meta-llama/Llama-3.3-70B-Instruct-Turbo')
    for (const bad of ['openai/gpt-4o', 'deepseek-ai/deepseek-v3', ' Qwen/Qwen2.5-72B-Instruct', 42, {}]) expect(resolveTextModel(bad)).toBeNull()
  })

  it('accepts only allow-listed FLUX models, with the env override first', () => {
    vi.stubEnv('DEEPINFRA_IMAGE_MODEL', '')
    expect(imageModels()).toEqual(['black-forest-labs/FLUX-1-schnell', 'black-forest-labs/FLUX-1.1-pro', 'black-forest-labs/FLUX-2-pro'])
    expect(resolveImageModel(undefined)).toBe('black-forest-labs/FLUX-1-schnell')
    expect(resolveImageModel('black-forest-labs/FLUX-2-pro')).toBe('black-forest-labs/FLUX-2-pro')
    expect(resolveImageModel('stabilityai/sdxl')).toBeNull()
    vi.stubEnv('DEEPINFRA_IMAGE_MODEL', 'black-forest-labs/FLUX-2-pro')
    expect(resolveImageModel(undefined)).toBe('black-forest-labs/FLUX-2-pro')
  })
})

describe('generateImage', () => {
  const b64 = Buffer.from('png!').toString('base64')

  it('refuses without a key and never calls fetch', async () => {
    vi.stubEnv('DEEPINFRA_API_KEY', '')
    expect(await generateImage('p', 'm', 'og')).toMatchObject({ ok: false, status: 503 })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('sends the mapped size and decodes b64_json', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ data: [{ b64_json: b64 }] })))
    const res = await generateImage('wings', 'black-forest-labs/FLUX-1-schnell', 'og')
    expect(res.ok && Buffer.from(res.bytes).toString()).toBe('png!')
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe(DEEPINFRA_IMAGE_URL)
    expect(JSON.parse(init.body)).toMatchObject({ size: '1216x640', response_format: 'b64_json', n: 1 })
    await generateImage('wings', 'm', 'square')
    expect(JSON.parse(fetchMock.mock.calls[1][1].body).size).toBe('1024x1024')
  })

  it('falls back to downloading data[0].url', async () => {
    fetchMock
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: [{ url: 'https://cdn.test/i.webp' }] })))
      .mockResolvedValueOnce(new Response('img', { headers: { 'content-type': 'image/webp' } }))
    const res = await generateImage('p', 'm', 'story')
    expect(res).toMatchObject({ ok: true, contentType: 'image/webp' })
  })

  it('502 on an upstream error or an empty reply', async () => {
    fetchMock.mockResolvedValueOnce(new Response('{}', { status: 422 }))
    expect(await generateImage('p', 'm', 'og')).toMatchObject({ ok: false, status: 502 })
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ data: [] })))
    expect(await generateImage('p', 'm', 'og')).toMatchObject({ ok: false, status: 502 })
  })

  it('aborts after 35 seconds with a 504', async () => {
    vi.useFakeTimers()
    fetchMock.mockImplementation((_url: string, init: RequestInit) => new Promise((_, reject) => {
      init.signal!.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
    }))
    const pending = generateImage('p', 'm', 'og')
    await vi.advanceTimersByTimeAsync(DEEPINFRA_IMAGE_TIMEOUT_MS)
    expect(await pending).toMatchObject({ ok: false, status: 504 })
  })
})
