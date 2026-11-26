'use client'

// Create/edit form and sort controls shared by the unified Deals tabs and the
// standalone /admin/deal-sections and /admin/deal-categories pages.

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import toast from 'react-hot-toast'
import { ArrowDown, ArrowUp, Loader2 } from 'lucide-react'
import { FOCUS_RING, INPUT_BASE, LABEL_CLS } from '@/components/admin/menu-item-editor/constants'
import { ImageUpload } from './ImageUpload'
import type { DealCategory, DealSection } from './shared'

const INPUT = `w-full h-11 ${INPUT_BASE}`

export type CatalogKind = 'sections' | 'categories'

const API: Record<CatalogKind, string> = { sections: 'deal-sections', categories: 'deal-categories' }
const UPLOAD_FOLDER: Record<CatalogKind, string> = { sections: 'deal-sections', categories: 'deal-categories' }

/** A slug the section/category can keep without surprising anyone. */
const slugify = (s: string) =>
  s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')

interface FormState {
  name: string
  slug: string
  image_url: string
  section_id: string
  sort_order: number
  is_active: boolean
}

/** A blank form. A category starts with no section so the choice is deliberate. */
const emptyForm = (nextSortOrder: number): FormState => ({
  name: '',
  slug: '',
  image_url: '',
  section_id: '',
  sort_order: nextSortOrder,
  is_active: true,
})

export function CatalogForm({ kind, initial, sections, afterSave, nextSortOrder = 0 }: {
  kind: CatalogKind
  initial?: DealSection | DealCategory
  sections: DealSection[]
  afterSave?: () => void
  /** Where a newly created item should sort. Ties make the storefront order unstable. */
  nextSortOrder?: number
}) {
  const router = useRouter()
  const isEdit = Boolean(initial)
  const [form, setForm] = useState<FormState>({
    name: initial?.name ?? '',
    slug: initial?.slug ?? '',
    image_url: initial?.image_url ?? '',
    section_id: (initial as DealCategory | undefined)?.section_id ?? '',
    sort_order: initial?.sort_order ?? nextSortOrder,
    is_active: initial?.is_active ?? true,
  })
  const [slugTouched, setSlugTouched] = useState(isEdit)
  const [file, setFile] = useState<File | null>(null)
  // Bumped after a create so the file input and dropzone remount empty.
  const [formKey, setFormKey] = useState(0)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const preview = form.image_url
  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setForm((f) => ({ ...f, [key]: value }))

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    if (saving) return

    // A category must be filed under a section, so refuse a blank choice rather
    // than letting it default to whichever section happened to be first.
    if (kind === 'categories' && !form.section_id) {
      return setError('Please choose a section before saving.')
    }
    if (!form.name.trim()) return setError('Give it a name.')
    if (!file && !form.image_url) return setError('An image is required.')

    setSaving(true)
    try {
      let imageUrl = form.image_url
      if (file) {
        const fd = new FormData()
        fd.append('file', file)
        fd.append('folder', UPLOAD_FOLDER[kind])
        const up = await fetch('/api/admin/menu/upload', { method: 'POST', body: fd })
        const upData = await up.json().catch(() => ({}))
        if (!up.ok) throw new Error(`Image upload failed: ${upData.error ?? 'Unknown error'}`)
        imageUrl = upData.url
      }

      const payload: Record<string, unknown> = {
        name: form.name.trim(),
        // Only send a slug when it is a real slug; blank lets the API keep the current one.
        ...(form.slug.trim() ? { slug: form.slug.trim() } : {}),
        image_url: imageUrl,
        sort_order: form.sort_order,
        is_active: form.is_active,
      }
      if (kind === 'categories') payload.section_id = form.section_id

      const res = await fetch(isEdit ? `/api/admin/${API[kind]}/${initial!.id}` : `/api/admin/${API[kind]}`, {
        method: isEdit ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error ?? 'Save failed')

      toast.success(isEdit ? `Saved ${form.name.trim()}` : `Created ${form.name.trim()}`)
      if (isEdit) {
        setFile(null)
        if (afterSave) afterSave()
        else router.push('/admin/deals')
      } else {
        // Clear every field so the next item can be typed straight away.
        setForm(emptyForm(nextSortOrder))
        setSlugTouched(false)
        setFile(null)
        setFormKey((k) => k + 1)
        if (afterSave) afterSave()
        else router.refresh()
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed')
    } finally {
      // Always clear the spinner, including the success path that used to leave
      // the button stuck on "Saving...".
      setSaving(false)
    }
  }

  const noun = kind === 'sections' ? 'section' : 'category'

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-5 max-w-xl">
      {error && (
        <p role="alert" className="text-sm text-red-300 bg-red-500/10 border border-red-500/20 rounded-xl px-3.5 py-2.5">{error}</p>
      )}

      <div>
        <label htmlFor="cat-name" className={LABEL_CLS}>{noun === 'section' ? 'Section name' : 'Category name'}</label>
        <input
          id="cat-name"
          value={form.name}
          onChange={(e) => {
            set('name', e.target.value)
            if (!slugTouched) set('slug', slugify(e.target.value))
          }}
          placeholder={noun === 'section' ? 'e.g. Peri-Peri Chicken' : 'e.g. PERI WINGS'}
          className={INPUT}
        />
      </div>

      {kind === 'categories' && (
        <div>
          <label htmlFor="cat-section" className={LABEL_CLS}>Section</label>
          <select
            id="cat-section"
            value={form.section_id}
            onChange={(e) => set('section_id', e.target.value)}
            aria-invalid={!form.section_id}
            aria-describedby="cat-section-hint"
            className={INPUT}
          >
            <option value="">-- Select a section --</option>
            {sections.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          <p id="cat-section-hint" className={`text-xs mt-1 ${form.section_id ? 'text-zinc-500' : 'text-amber-400'}`}>
            {form.section_id
              ? 'Moving it takes every deal inside to the new section.'
              : 'Required — a section decides where this category appears on the storefront.'}
          </p>
        </div>
      )}

      <div>
        <label htmlFor="cat-slug" className={LABEL_CLS}>Slug</label>
        <input
          id="cat-slug"
          value={form.slug}
          onChange={(e) => { setSlugTouched(true); set('slug', slugify(e.target.value)) }}
          placeholder="peri-peri-chicken"
          className={INPUT}
        />
      </div>

      <div>
        <ImageUpload
          key={formKey}
          id="cat-image"
          label={`${noun === 'section' ? 'Section' : 'Category'} image (required)`}
          file={file}
          onFileChange={setFile}
          previewUrl={preview}
          onClearExisting={() => set('image_url', '')}
          disabled={saving}
        />
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label htmlFor="cat-sort" className={LABEL_CLS}>Sort order</label>
          <input
            id="cat-sort"
            type="number"
            value={form.sort_order}
            onChange={(e) => set('sort_order', parseInt(e.target.value) || 0)}
            className={INPUT}
          />
        </div>
        <div>
          <label htmlFor="cat-active" className={LABEL_CLS}>Visibility</label>
          <select id="cat-active" value={form.is_active ? 'on' : 'off'} onChange={(e) => set('is_active', e.target.value === 'on')} className={INPUT}>
            <option value="on">Active</option>
            <option value="off">Inactive</option>
          </select>
        </div>
      </div>

      <div className="flex gap-3 pt-1">
        <button
          type="submit"
          disabled={saving}
          className={`h-11 px-5 inline-flex items-center justify-center gap-2 rounded-xl bg-brand-red text-white text-sm font-semibold hover:bg-red-600 transition-colors disabled:opacity-60 ${FOCUS_RING}`}
        >
          {saving && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
          {saving ? 'Saving…' : isEdit ? 'Save changes' : `Create ${noun}`}
        </button>
      </div>
    </form>
  )
}

/**
 * Swaps sort_order with the neighbour and saves both, so a move is one round
 * trip per row but never leaves two rows on the same number.
 */
export function SortButtons({ kind, items, index, onDone }: {
  kind: CatalogKind
  items: { id: string; sort_order: number }[]
  index: number
  onDone: () => void
}) {
  const [busy, setBusy] = useState(false)
  const prev = items[index - 1]
  const next = items[index + 1]

  async function move(target?: { id: string; sort_order: number }) {
    if (!target || busy) return
    const self = items[index]
    setBusy(true)
    try {
      await Promise.all([
        fetch(`/api/admin/${API[kind]}/${self.id}`, {
          method: 'PATCH', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sort_order: target.sort_order }),
        }),
        fetch(`/api/admin/${API[kind]}/${target.id}`, {
          method: 'PATCH', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sort_order: self.sort_order }),
        }),
      ])
      onDone()
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col">
      <button
        type="button" onClick={() => move(prev)} disabled={!prev || busy}
        aria-label="Move up"
        className="h-5 w-6 flex items-center justify-center text-zinc-500 hover:text-white disabled:opacity-25"
      >
        <ArrowUp className="w-3.5 h-3.5" />
      </button>
      <button
        type="button" onClick={() => move(next)} disabled={!next || busy}
        aria-label="Move down"
        className="h-5 w-6 flex items-center justify-center text-zinc-500 hover:text-white disabled:opacity-25"
      >
        <ArrowDown className="w-3.5 h-3.5" />
      </button>
    </div>
  )
}

/** The 409 body the delete routes return when a parent still has children. */
export interface DeleteConflict {
  error: string
  cascadable?: boolean
  categories?: number
  deals?: number
}

export function DeleteModal({ conflict, busy, onCancel, onConfirm }: {
  conflict: DeleteConflict
  busy: boolean
  onCancel: () => void
  onConfirm: () => void
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" role="dialog" aria-modal="true">
      <div className="w-full max-w-md rounded-2xl bg-zinc-900 border border-zinc-800 p-6">
        <h2 className="text-lg font-bold text-white">Delete this and its contents?</h2>
        <p className="mt-2 text-sm text-zinc-400">{conflict.error}</p>
        <div className="mt-4 flex gap-3">
          <button onClick={onCancel} disabled={busy} className={`h-11 px-4 rounded-xl border border-zinc-700 text-sm font-medium text-zinc-300 hover:bg-zinc-800 ${FOCUS_RING}`}>
            Cancel
          </button>
          <button onClick={onConfirm} disabled={busy} className={`h-11 px-4 rounded-xl bg-red-600 text-white text-sm font-semibold hover:bg-red-500 disabled:opacity-60 ${FOCUS_RING}`}>
            {busy ? 'Deleting…' : 'Delete everything'}
          </button>
        </div>
      </div>
    </div>
  )
}
