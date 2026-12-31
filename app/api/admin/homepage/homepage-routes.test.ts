import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import sharp from 'sharp'
import { effectivePermissions, type StaffRole } from '@/lib/staff/promote'

const { getPerms, upload, exists, update, revalidateTag } = vi.hoisted(() => ({
  getPerms: vi.fn(), upload: vi.fn(), exists: vi.fn(), update: vi.fn(), revalidateTag: vi.fn(),
}))
vi.mock('next/cache', () => ({ revalidateTag, revalidatePath: vi.fn(), unstable_cache: (fn: unknown) => fn }))
vi.mock('@/lib/get-user-permissions', async (original) => ({
  ...(await original<typeof import('@/lib/get-user-permissions')>()), getUserPermissions: getPerms,
}))
vi.mock('@/lib/supabase-admin', () => {
  const row = { single: async () => ({ data: { hero_image: null }, error: null }) }
  return {
    supabaseAdmin: {
      from: () => ({ update: (v: unknown) => { update(v); return { eq: () => ({ select: () => row }) } } }),
      storage: { from: () => ({ upload, exists, getPublicUrl: (p: string) => ({ data: { publicUrl: `https://img.test/${p}` } }) }) },
    },
  }
})

import { GET, PATCH } from './route'
import { POST } from './hero/route'

const as = (role: StaffRole, ticked: string[] = []) =>
  getPerms.mockResolvedValue({ email: 's@x.test', role, permissions: effectivePermissions(role, ticked), isOwner: role === 'owner' })
const picture = (width: number, height: number) => sharp({ create: { width, height, channels: 3, background: '#E4002B' } })
const send = (bytes: Uint8Array | string, name = 'a.jpg', type = 'image/jpeg') => {
  const form = new FormData()
  form.append('file', new File([bytes as BlobPart], name, { type }))
  return POST(new NextRequest('http://localhost/api/admin/homepage/hero', { method: 'POST', body: form }))
}
const patch = (body: unknown) => PATCH(new NextRequest('http://localhost/api/admin/homepage', { method: 'PATCH', body: JSON.stringify(body) }))
const GOOD = 'home-hero/3f2504e0-4f89-41d3-9a0c-0305e82c3301-2400x1500.webp'

beforeEach(() => {
  vi.clearAllMocks()
  as('manager')
  upload.mockResolvedValue({ error: null })
  exists.mockResolvedValue({ data: true })
})

describe('who may change the homepage', () => {
  it('refuses visitors and staff without the permission, on every route', async () => {
    getPerms.mockResolvedValue(null)
    expect([(await GET()).status, (await patch({ hero_image: null })).status, (await send('x')).status]).toEqual([401, 401, 401])
    as('staff', ['MenuManager', 'StoreSettings'])
    expect([(await GET()).status, (await patch({ hero_image: null })).status, (await send('x')).status]).toEqual([403, 403, 403])
    expect(update).not.toHaveBeenCalled()
    expect(upload).not.toHaveBeenCalled()
  })

  it.each(['owner', 'admin', 'manager'] as const)('lets a %s publish with nothing ticked', async (role) => {
    as(role)
    expect((await patch({ hero_image: null })).status).toBe(200)
    expect(revalidateTag).toHaveBeenCalledWith('homepage', { expire: 0 })
  })
})

describe('uploading a hero picture', () => {
  it('stores a good one as WebP and does not publish it', async () => {
    const res = await send(await picture(2400, 1500).jpeg().toBuffer())
    expect(res.status).toBe(201)
    const { path } = await res.json()
    expect(path).toMatch(/^home-hero\/.+-2400x1500\.webp$/)
    expect((await sharp(upload.mock.calls[0][1]).metadata()).format).toBe('webp')
    expect(update).not.toHaveBeenCalled()
  })

  it('refuses a small one, giving both sizes', async () => {
    const res = await send(await picture(1200, 800).png().toBuffer())
    expect(res.status).toBe(400)
    expect((await res.json()).error).toContain('must be at least 1920 x 1016 pixels; yours is 1200 x 800 pixels')
    expect(upload).not.toHaveBeenCalled()
  })

  it('measures a sideways phone photo the way it is seen', async () => {
    const res = await send(await picture(1080, 1920).jpeg().withMetadata({ orientation: 6 }).toBuffer())
    expect(res.status).toBe(201)
    expect((await res.json()).path).toContain('-1920x1080.webp')
  })

  it('goes by the content of the file, not its name or type', async () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="2400" height="1500"/>'
    for (const bytes of ['not a picture', svg, new Uint8Array(await picture(2400, 1500).gif().toBuffer())]) {
      const res = await send(bytes)
      expect(res.status).toBe(400)
      expect((await res.json()).error).toContain('JPG, PNG or WebP')
    }
  })

  it('refuses a damaged picture and one over the size limit', async () => {
    const jpeg = await sharp({ create: { width: 2400, height: 1500, channels: 3, background: '#000', noise: { type: 'gaussian', mean: 128, sigma: 30 } } }).jpeg().toBuffer()
    expect((await send(new Uint8Array(jpeg.subarray(0, jpeg.length / 2)))).status).toBe(400)
    const res = await send(new Uint8Array(4 * 1024 * 1024 + 1))
    expect((await res.json()).error).toContain('4 MB or smaller')
    expect(upload).not.toHaveBeenCalled()
  })
})

describe('publishing', () => {
  it('only publishes a picture that passed the checks and is still there', async () => {
    expect((await patch({ hero_image: GOOD })).status).toBe(200)
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ hero_image: GOOD, updated_by: 's@x.test' }))
    update.mockClear()
    for (const bad of ['https://evil.test/x.webp', GOOD.replace('2400x1500', '800x600'), 7]) {
      expect((await patch({ hero_image: bad })).status).toBe(400)
    }
    exists.mockResolvedValue({ data: false })
    expect((await patch({ hero_image: GOOD })).status).toBe(400)
    expect(update).not.toHaveBeenCalled()
  })

  it('saves only the deals choice, and refuses a bad one', async () => {
    const deal = '3f2504e0-4f89-41d3-9a0c-0305e82c3301'
    const good = { deals_mode: 'deals', deal_ids: [deal], deal_category_ids: [] }
    expect((await patch({ ...good, products_mode: 'auto', updated_by: 'someone' })).status).toBe(200)
    expect(update).toHaveBeenCalledWith({ ...good, updated_at: expect.any(String), updated_by: 's@x.test' })
    expect(revalidateTag).toHaveBeenCalledWith('homepage', { expire: 0 })
    update.mockClear()
    as('staff', ['Deals'])
    expect((await patch(good)).status).toBe(403)
    as('manager')
    expect((await patch({ ...good, deal_ids: [] })).status).toBe(400)
    expect(update).not.toHaveBeenCalled()
  })

  it('refuses an empty choice of products', async () => {
    const res = await patch({ products_mode: 'products', products: [], category_ids: [] })
    expect(res.status).toBe(400)
    expect(update).not.toHaveBeenCalled()
  })
})
