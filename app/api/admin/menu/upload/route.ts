import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { getUserPermissions, hasPermission } from '@/lib/get-user-permissions'

const BUCKET = 'menu-images'

// Creates the public bucket on first use so no manual SQL/migration is required.
async function ensureBucket() {
  const { data } = await supabaseAdmin.storage.getBucket(BUCKET)
  if (data) return
  await supabaseAdmin.storage.createBucket(BUCKET, {
    public: true,
    allowedMimeTypes: ['image/png', 'image/jpeg', 'image/webp', 'image/gif'],
    fileSizeLimit: '5MB',
  })
}

export async function POST(request: NextRequest) {
  const perms = await getUserPermissions()
  // The deals builder uploads artwork for a deal through the same bucket.
  if (!perms || !(hasPermission(perms, 'MenuManager') || hasPermission(perms, 'Deals'))) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const form = await request.formData()
  const file = form.get('file')

  if (!(file instanceof File)) {
    return NextResponse.json({ error: 'No file provided' }, { status: 400 })
  }

  await ensureBucket()

  // Sections, categories and deals each get their own folder so the bucket
  // stays browsable; anything unrecognised falls back to the item folder.
  const rawPrefix = String(form.get('folder') ?? 'menu-items')
  const folder = ['menu-items', 'deal-sections', 'deal-categories', 'deals'].includes(rawPrefix)
    ? rawPrefix
    : 'menu-items'

  const ext  = file.name.split('.').pop() || 'jpg'
  const path = `${folder}/${Date.now()}.${ext}`

  const { error: uploadErr } = await supabaseAdmin.storage
    .from(BUCKET)
    .upload(path, file, { upsert: true, contentType: file.type })

  if (uploadErr) {
    return NextResponse.json({ error: uploadErr.message }, { status: 500 })
  }

  const { data: { publicUrl } } = supabaseAdmin.storage.from(BUCKET).getPublicUrl(path)
  return NextResponse.json({ url: publicUrl }, { status: 201 })
}
