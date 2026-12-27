import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const rpc = vi.fn()
const permissions = vi.fn()
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { rpc: (...a: unknown[]) => rpc(...a) } }))
vi.mock('@/lib/get-user-permissions', () => ({ getUserPermissions: () => permissions() }))

import { POST } from './route'

const BROWSER = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1'
const send = (body: string, headers: Record<string, string> = {}) => POST(new NextRequest('http://shop.test/api/visit', {
  method: 'POST', body,
  headers: { origin: 'http://shop.test', host: 'shop.test', 'user-agent': BROWSER, 'x-real-ip': '81.2.69.142', ...headers },
}))

beforeEach(() => {
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-secret'
  rpc.mockReset().mockResolvedValue({ error: null })
  permissions.mockReset().mockResolvedValue(null)
})

describe('POST /api/visit', () => {
  it('counts a page by name and never passes on the address, browser or full path', async () => {
    const res = await send('{"path":"/track/ABC123?t=secret"}')
    expect(res.status).toBe(204)
    expect(res.headers.get('set-cookie')).toBeNull()
    const [name, args] = rpc.mock.calls[0]
    expect(name).toBe('record_page_view')
    expect(args.p_path).toBe('/track')
    expect(args.p_visitor).toMatch(/^[0-9a-f]{64}$/)
    expect(args.p_network).toMatch(/^[0-9a-f]{64}$/)
    expect(JSON.stringify(args)).not.toMatch(/81\.2|iPhone|ABC123|secret/)
  })
  it.each([
    ['another site', '{"path":"/"}', { origin: 'http://evil.test' }, 403],
    ['a body that is too long', JSON.stringify({ path: `/${'a'.repeat(700)}` }), {}, 413],
    ['something that is not JSON', 'hello', {}, 400],
    ['no path', '{}', {}, 400],
    ['a staff page', '{"path":"/admin/orders"}', {}, 400],
    ['a bot', '{"path":"/"}', { 'user-agent': 'Googlebot/2.1' }, 204],
  ])('does not count %s', async (_name, body, headers, status) => {
    expect((await send(body, headers as Record<string, string>)).status).toBe(status)
    expect(rpc).not.toHaveBeenCalled()
  })
  it('does not count signed-in staff, but does count signed-in customers', async () => {
    permissions.mockResolvedValue({ email: 's@x' })
    await send('{"path":"/"}', { cookie: 'sb-local-auth-token=x' })
    expect(rpc).not.toHaveBeenCalled()
    permissions.mockResolvedValue(null)
    await send('{"path":"/"}', { cookie: 'sb-local-auth-token=x' })
    expect(rpc).toHaveBeenCalledTimes(1)
  })
  it('a database fault never reaches the customer', async () => {
    rpc.mockResolvedValue({ error: { message: 'down' } })
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect((await send('{"path":"/"}')).status).toBe(204)
    log.mockRestore()
  })
})
