import { NextResponse } from 'next/server'
import { requireMarketing } from '@/lib/marketing/require-marketing'
import { uploadCampaignImage } from '@/lib/marketing/campaigns-server'

export const dynamic = 'force-dynamic'

const UPLOAD_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const
const UPLOAD_MAX_BYTES = 5 * 1024 * 1024

/** A campaign photo: PNG, JPEG or WebP up to 5 MB, stored under a unique public URL. */
export async function POST(req: Request) {
  const gate = await requireMarketing()
  if ('response' in gate) return gate.response

  const form = await req.formData().catch(() => null)
  const file = form?.get('file')
  if (!(file instanceof File)) return NextResponse.json({ error: 'Choose an image to upload' }, { status: 400 })
  if (!(UPLOAD_TYPES as readonly string[]).includes(file.type)) {
    return NextResponse.json({ error: 'Use a PNG, JPEG or WebP image' }, { status: 415 })
  }
  if (file.size === 0 || file.size > UPLOAD_MAX_BYTES) {
    return NextResponse.json({ error: 'Images must be under 5 MB' }, { status: 413 })
  }
  const res = await uploadCampaignImage(new Uint8Array(await file.arrayBuffer()), file.type)
  if (!res.ok) return NextResponse.json({ error: res.error }, { status: res.status })
  return NextResponse.json({ imageUrl: res.data }, { status: 201 })
}
