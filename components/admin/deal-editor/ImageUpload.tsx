'use client'

// One image picker for sections, categories and deals. Drag-and-drop and
// click-to-browse share the same hidden input so both paths behave identically.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Image from 'next/image'
import { ImageOff, ImagePlus, Trash2, UploadCloud } from 'lucide-react'
import { FOCUS_RING } from '@/components/admin/menu-item-editor/constants'

export const ACCEPTED_IMAGES = 'image/png,image/jpeg,image/webp,image/gif'
const MAX_IMAGE_BYTES = 5 * 1024 * 1024

/** Rejects the wrong file type before upload; the bucket enforces the same rules. */
function validateFile(file: File): string | null {
  if (!ACCEPTED_IMAGES.split(',').includes(file.type)) {
    return 'Use a PNG, JPG, WebP or GIF image.'
  }
  if (file.size > MAX_IMAGE_BYTES) {
    return 'That image is larger than 5MB. Use a smaller file or compress it.'
  }
  return null
}

export function ImageUpload({
  id,
  file,
  onFileChange,
  previewUrl,
  onClearExisting,
  disabled,
  label,
}: {
  id: string
  /** The newly chosen file, before it is uploaded. */
  file: File | null
  onFileChange: (file: File | null) => void
  /** An already saved image; shown when no new file has been picked. */
  previewUrl: string
  /** Detach the saved image so the operator can upload a different one. */
  onClearExisting?: () => void
  disabled?: boolean
  label: string
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)
  const [fileError, setFileError] = useState<string | null>(null)

  // Derived during render so a new pick cancels the old blob immediately; the
  // cleanup only revokes it, which is all the effect is allowed to do.
  const objectUrl = useMemo(() => (file ? URL.createObjectURL(file) : null), [file])
  useEffect(() => () => { if (objectUrl) URL.revokeObjectURL(objectUrl) }, [objectUrl])

  const accept = useCallback((next: File | undefined) => {
    if (!next) return
    const problem = validateFile(next)
    setFileError(problem)
    if (problem) return
    onFileChange(next)
  }, [onFileChange])

  const shown = objectUrl ?? previewUrl
  const fileName = file?.name ?? null

  function clear() {
    setFileError(null)
    onFileChange(null)
    if (inputRef.current) inputRef.current.value = ''
    onClearExisting?.()
  }

  return (
    <div className="space-y-2">
      <p className="text-xs font-medium text-zinc-400">{label}</p>
      <input
        ref={inputRef}
        id={id}
        type="file"
        accept={ACCEPTED_IMAGES}
        disabled={disabled}
        className="sr-only"
        onChange={(e) => {
          accept(e.target.files?.[0])
          // Reset so re-picking the same filename still fires onChange.
          e.target.value = ''
        }}
      />

      {shown ? (
        <div className="flex flex-wrap items-start gap-3">
          <div className="relative w-28 h-28 shrink-0 rounded-xl overflow-hidden bg-zinc-800 border border-zinc-700">
            <Image src={shown} alt={`${label} preview`} fill className="object-cover" sizes="112px" unoptimized />
          </div>
          <div className="min-w-0 flex-1 space-y-2 py-1">
            <p className="text-sm text-zinc-300 break-words">
              <span className="sr-only">Selected file: </span>
              {fileName ?? 'Current image'}
            </p>
            {file && <p className="text-xs text-zinc-500">{(file.size / 1024).toFixed(0)} KB - uploads when you save</p>}
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={disabled}
                onClick={() => inputRef.current?.click()}
                className={`inline-flex min-h-11 items-center gap-2 rounded-xl border border-zinc-700 px-3.5 text-sm font-medium text-zinc-200 hover:bg-zinc-800 transition-colors disabled:opacity-60 ${FOCUS_RING}`}
              >
                <ImagePlus className="w-4 h-4" aria-hidden="true" /> {file ? 'Choose a different image' : 'Change image'}
              </button>
              <button
                type="button"
                disabled={disabled}
                onClick={clear}
                className={`inline-flex min-h-11 items-center gap-2 rounded-xl border border-zinc-700 px-3.5 text-sm font-medium text-zinc-400 hover:text-red-300 hover:border-red-500/40 hover:bg-red-500/10 transition-colors disabled:opacity-60 ${FOCUS_RING}`}
              >
                <Trash2 className="w-4 h-4" aria-hidden="true" /> Remove
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div
          role="button"
          tabIndex={disabled ? -1 : 0}
          aria-disabled={disabled}
          aria-describedby={`${id}-hint`}
          onClick={() => !disabled && inputRef.current?.click()}
          onKeyDown={(e) => {
            if (disabled) return
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              inputRef.current?.click()
            }
          }}
          onDragOver={(e) => {
            if (disabled) return
            e.preventDefault()
            setDragging(true)
          }}
          onDragLeave={(e) => {
            // Ignore the dragleave fired when moving over a child element.
            if (e.currentTarget.contains(e.relatedTarget as Node | null)) return
            setDragging(false)
          }}
          onDrop={(e) => {
            if (disabled) return
            e.preventDefault()
            setDragging(false)
            const dropped = e.dataTransfer.files?.[0]
            if (dropped) accept(dropped)
          }}
          className={`flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-4 py-8 text-center transition-colors cursor-pointer ${
            dragging
              ? 'border-brand-red bg-brand-red/10'
              : 'border-zinc-700 bg-zinc-800/40 hover:border-zinc-500'
          } ${disabled ? 'opacity-60 cursor-not-allowed' : ''} ${FOCUS_RING}`}
        >
          <UploadCloud className={`w-7 h-7 ${dragging ? 'text-brand-red' : 'text-zinc-500'}`} aria-hidden="true" />
          <span className="text-sm font-medium text-zinc-200">
            {dragging ? 'Drop the image to upload' : 'Drag an image here, or click to browse'}
          </span>
          <span id={`${id}-hint`} className="text-xs text-zinc-500">PNG, JPG, WebP or GIF - up to 5MB</span>
        </div>
      )}

      {fileError && (
        <p role="alert" className="flex items-center gap-1.5 text-xs text-red-300">
          <ImageOff className="w-3.5 h-3.5" aria-hidden="true" /> {fileError}
        </p>
      )}
    </div>
  )
}
