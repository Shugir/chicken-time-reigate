'use client'

import { AlertTriangle, CheckCircle2, Loader2, Save } from 'lucide-react'
import type { Profile } from './types'
import { SaveBadge, Skeleton, inputClass, labelClass } from './ui'

export function ProfileForm({
  profile,
  loading,
  saving,
  saved,
  error,
  email,
  onChange,
  onSave,
}: {
  profile: Profile
  loading: boolean
  saving: boolean
  saved: boolean
  error: string | null
  email: string | null | undefined
  onChange: (next: Profile) => void
  onSave: () => void
}) {
  if (loading) {
    return <Skeleton className="h-72 w-full" />
  }

  const saveState = saving ? 'saving' : error ? 'error' : saved ? 'saved' : 'idle'

  return (
    <form
      className="rounded-2xl border border-zinc-200 bg-white p-5 dark:border-white/10 dark:bg-zinc-900/60"
      onSubmit={(e) => {
        e.preventDefault()
        onSave()
      }}
    >
      <div className="mb-5 flex items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-brand-dark dark:text-white">Saved details</h3>
          <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
            Used to fill your delivery details at checkout.
          </p>
        </div>
        <SaveBadge state={saveState} error={error} />
      </div>

      <div className="space-y-4">
        <div>
          <label htmlFor="profile-name" className={labelClass}>
            Full name
          </label>
          <input
            id="profile-name"
            type="text"
            autoComplete="name"
            value={profile.full_name ?? ''}
            onChange={(e) => onChange({ ...profile, full_name: e.target.value || null })}
            className={inputClass}
            placeholder="Jane Smith"
          />
        </div>

        <div>
          <label htmlFor="profile-phone" className={labelClass}>
            Phone
          </label>
          <input
            id="profile-phone"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            value={profile.phone ?? ''}
            onChange={(e) => onChange({ ...profile, phone: e.target.value || null })}
            className={inputClass}
            placeholder="07700 900000"
          />
          <p className="mt-1 text-[11px] text-zinc-500">The driver calls this number if they cannot find you.</p>
        </div>

        <div>
          <label htmlFor="profile-address" className={labelClass}>
            Default delivery address
          </label>
          <textarea
            id="profile-address"
            rows={2}
            autoComplete="street-address"
            value={profile.address ?? ''}
            onChange={(e) => onChange({ ...profile, address: e.target.value || null })}
            className={`${inputClass} resize-none`}
            placeholder="123 High Street, Reigate"
          />
        </div>

        <div className="rounded-xl bg-zinc-50 px-3.5 py-2.5 dark:bg-white/[0.03]">
          <p className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">Email</p>
          <p className="truncate text-sm text-brand-dark dark:text-white">{email}</p>
        </div>

        {error && (
          <div role="alert" className="flex items-start gap-2.5 rounded-lg border border-red-500/20 bg-red-500/10 px-3.5 py-2.5">
            <AlertTriangle size={15} aria-hidden="true" className="mt-0.5 shrink-0 text-red-600 dark:text-red-400" />
            <p className="text-sm text-red-700 dark:text-red-300">{error}</p>
          </div>
        )}

        <button
          type="submit"
          disabled={saving}
          className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-brand-red text-sm font-semibold text-white transition-colors hover:bg-red-700 disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red focus-visible:ring-offset-2 dark:focus-visible:ring-offset-zinc-900"
        >
          {saving ? (
            <>
              <Loader2 size={15} className="animate-spin" aria-hidden="true" />
              Saving
            </>
          ) : saved ? (
            <>
              <CheckCircle2 size={15} aria-hidden="true" />
              Saved
            </>
          ) : (
            <>
              <Save size={15} aria-hidden="true" />
              Save changes
            </>
          )}
        </button>
      </div>
    </form>
  )
}
