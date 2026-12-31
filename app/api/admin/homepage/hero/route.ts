import { randomUUID } from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { requireDesignPage } from '@/lib/homepage/require-design-page'
import { checkHeroSize, heroPath, HERO_FORMATS, HERO_MAX_BYTES } from '@/lib/homepage/hero'
import { heroUrl, SITE_IMAGES } from '@/lib/homepage/server'
import { supabaseAdmin } from '@/lib/supabase-admin'

export const runtime = 'nodejs'

const TYPE_ERROR = 'The picture must be a JPG, PNG or WebP file.'
const SIZE_ERROR = `The picture file must be ${HERO_MAX_BYTES / 1024 / 1024} MB or smaller.`

const refuse = (error: string, extra: object = {}) => NextResponse.json({ error, ...extra }, { status: 400 })

/**
 * Checks a new hero picture and stores it, without showing it to customers: that is the PATCH
 * in ../route.ts, after staff have looked at the preview.
 */
export async function POST(request: NextRequest) {
  const gate = await requireDesignPage()
  if ('response' in gate) return gate.response

  const file = (await request.formData().catch(() => null))?.get('file')
  if (!(file instanceof File) || file.size === 0) return refuse('Choose a picture to upload.')
  if (file.size > HERO_MAX_BYTES) return refuse(SIZE_ERROR)

  // The file's own bytes decide: its name and type are whatever the browser says.
  const sharp = (await import('sharp')).default
  const image = sharp(Buffer.from(await file.arrayBuffer()), { limitInputPixels: 60_000_000 })
  const meta = await image.metadata().catch(() => null)
  if (!meta || !HERO_FORMATS.includes(meta.format)) return refuse(TYPE_ERROR)

  // As seen: phones often store a photo sideways with a note to turn it.
  const check = checkHeroSize(meta.autoOrient)
  if (!check.ok) return refuse(check.error!, { views: check.views })

  // Saved again as WebP, which proves the whole file is a picture and drops the photo's location data.
  const saved = await image.autoOrient().resize({ width: 3840, withoutEnlargement: true }).flatten({ background: '#0A0A0A' })
    .webp({ quality: 85 }).toBuffer({ resolveWithObject: true }).catch(() => null)
  if (!saved) return refuse('That picture could not be read. It may be damaged; try saving it again.')

  // ponytail: pictures never published stay in the bucket; clear them out if storage ever matters
  const path = heroPath(randomUUID(), saved.info)
  const { error } = await supabaseAdmin.storage.from(SITE_IMAGES)
    .upload(path, saved.data, { contentType: 'image/webp', cacheControl: '31536000' })
  if (error) {
    console.error('[homepage] hero upload failed:', error.message)
    return NextResponse.json({ error: 'The picture could not be saved. Please try again.' }, { status: 500 })
  }
  return NextResponse.json({ path, url: heroUrl(path), views: check.views }, { status: 201 })
}
