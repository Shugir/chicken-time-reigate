import { NextResponse } from 'next/server'
import { requireMarketing } from '@/lib/marketing/require-marketing'
import { generateImage, IMAGE_SIZES, resolveImageModel, type ImageAspect } from '@/lib/ai/deepinfra'
import { uploadCampaignImage } from '@/lib/marketing/campaigns-server'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/** Generates a FLUX image, stores it under a unique public URL and returns it. */
export async function POST(req: Request) {
  const gate = await requireMarketing()
  if ('response' in gate) return gate.response

  const b = ((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>
  const prompt = typeof b.prompt === 'string' ? b.prompt.replace(/\s+/g, ' ').trim().slice(0, 1000) : ''
  if (!prompt) return NextResponse.json({ error: 'Describe the image first' }, { status: 400 })
  const aspect = (b.aspectRatio ?? 'og') as ImageAspect
  if (!(aspect in IMAGE_SIZES)) return NextResponse.json({ error: 'Choose a shape' }, { status: 400 })
  const model = resolveImageModel(b.imageModel)
  if (!model) return NextResponse.json({ error: 'That image model is not allowed' }, { status: 400 })

  const image = await generateImage(prompt, model, aspect)
  if (!image.ok) return NextResponse.json({ error: image.error }, { status: image.status })
  const stored = await uploadCampaignImage(image.bytes, image.contentType)
  if (!stored.ok) return NextResponse.json({ error: stored.error }, { status: stored.status })
  return NextResponse.json({ imageUrl: stored.data }, { headers: { 'Cache-Control': 'no-store' } })
}
