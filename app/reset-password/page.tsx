'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { ArrowLeft, Lock, Eye, EyeOff, Loader2, AlertCircle, ChevronRight } from 'lucide-react'
import toast from 'react-hot-toast'
import { supabase } from '@/lib/supabase-browser'
import { ThemeToggle } from '@/components/ThemeToggle'
import { MIN_PASSWORD_LENGTH, newPasswordProblem, recoveryFromHash } from '@/lib/auth/password-reset'

const INPUT =
  'w-full pl-10 pr-11 py-3 rounded-xl border border-gray-200 text-sm text-brand-dark placeholder:text-gray-400 focus:outline-none focus:border-brand-red focus:ring-2 focus:ring-brand-red/10 transition dark:bg-zinc-900 dark:border-zinc-700 dark:text-white dark:placeholder:text-zinc-600'

export default function ResetPasswordPage() {
  const router = useRouter()
  // 'checking' while the browser client exchanges the ?code from the email link for a session.
  const [state, setState]       = useState<'checking' | 'ready' | 'invalid'>('checking')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm]   = useState('')
  const [show, setShow]         = useState(false)
  const [saving, setSaving]     = useState(false)
  const [error, setError]       = useState<string | null>(null)

  useEffect(() => {
    let active = true
    const recovery = recoveryFromHash(window.location.hash)
    if (recovery) {
      // The link opens an account, so it must not stay in the address bar or history.
      window.history.replaceState(null, '', window.location.pathname)
      const opened = recovery === 'invalid' ? Promise.resolve(false)
        : supabase.auth.setSession(recovery).then(({ error }) => !error, () => false)
      opened.then((ok) => { if (active) setState(ok ? 'ready' : 'invalid') })
      return () => { active = false }
    }
    // getSession waits for the client's own URL handling (PKCE code exchange) to finish.
    supabase.auth.getSession().then(({ data }) => {
      if (!active) return
      const linkError = new URLSearchParams(window.location.search).get('error')
      setState(data.session && !linkError ? 'ready' : 'invalid')
    })
    return () => { active = false }
  }, [])

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    const problem = newPasswordProblem(password, confirm)
    if (problem) { setError(problem); return }
    setSaving(true)
    setError(null)
    const { error: updateError } = await supabase.auth.updateUser({ password })
    if (updateError) {
      setError(updateError.message)
      setSaving(false)
      return
    }
    toast.success('Password updated.')
    const res = await fetch('/api/auth/role')
    const { isStaff, isDriver } = await res.json().catch(() => ({ isStaff: false, isDriver: false }))
    router.push(isDriver ? '/driver/dashboard' : isStaff ? '/admin/redirect' : '/account')
    router.refresh()
  }

  return (
    <div className="min-h-[calc(100dvh-4rem)] grid place-items-center bg-white dark:bg-zinc-950 px-6 sm:px-12">
      <div className="w-full max-w-sm py-10">
        <div className="flex items-center justify-between mb-8">
          <Link
            href="/sign-in"
            className="inline-flex items-center gap-1.5 min-h-11 text-gray-400 hover:text-gray-700 dark:text-zinc-500 dark:hover:text-zinc-300 text-xs font-semibold uppercase tracking-wider transition-colors"
          >
            <ArrowLeft size={13} /> Back to sign in
          </Link>
          <ThemeToggle />
        </div>

        <div className="mb-8">
          <h1 className="font-heading font-black text-3xl text-brand-dark dark:text-white">Set a new password</h1>
          <p className="text-gray-500 dark:text-zinc-400 text-sm mt-1.5">Choose a password you have not used here before.</p>
        </div>

        {state === 'checking' && (
          <div role="status" className="flex items-center gap-2 text-sm text-gray-500 dark:text-zinc-400">
            <Loader2 className="w-4 h-4 animate-spin" /> Checking your reset link…
          </div>
        )}

        {state === 'invalid' && (
          <div role="alert" className="space-y-4">
            <div className="flex items-start gap-2.5 bg-red-50 border border-red-200 dark:bg-red-950/30 dark:border-red-900/50 rounded-xl px-3.5 py-3">
              <AlertCircle className="w-4 h-4 text-red-500 shrink-0 mt-0.5" />
              <p className="text-sm text-red-600 dark:text-red-400">This reset link is invalid or has expired. Request a new one.</p>
            </div>
            <Link
              href="/forgot-password"
              className="w-full flex items-center justify-center gap-2 bg-brand-red hover:bg-red-700 text-white font-black text-base py-3.5 rounded-2xl transition"
            >
              Send a new link <ChevronRight size={18} />
            </Link>
          </div>
        )}

        {state === 'ready' && (
          <form onSubmit={handleSubmit} className="space-y-4">
            {[
              { id: 'new-password', label: 'New password', value: password, set: setPassword, placeholder: `At least ${MIN_PASSWORD_LENGTH} characters` },
              { id: 'confirm-password', label: 'Confirm password', value: confirm, set: setConfirm, placeholder: 'Repeat your password' },
            ].map((f) => (
              <div key={f.id} className="space-y-1.5">
                <label htmlFor={f.id} className="text-xs font-bold text-gray-700 dark:text-zinc-400 uppercase tracking-wider">
                  {f.label}
                </label>
                <div className="relative">
                  <Lock size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400 dark:text-zinc-500 pointer-events-none" />
                  <input
                    id={f.id}
                    type={show ? 'text' : 'password'}
                    autoComplete="new-password"
                    minLength={MIN_PASSWORD_LENGTH}
                    value={f.value}
                    onChange={(e) => f.set(e.target.value)}
                    placeholder={f.placeholder}
                    required
                    className={INPUT}
                  />
                  {f.id === 'new-password' && (
                    <button
                      type="button"
                      onClick={() => setShow((s) => !s)}
                      aria-label={show ? 'Hide password' : 'Show password'}
                      className="absolute right-1 top-1/2 -translate-y-1/2 h-10 w-10 grid place-items-center text-gray-400 hover:text-gray-600 dark:text-zinc-500 dark:hover:text-zinc-300"
                    >
                      {show ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  )}
                </div>
              </div>
            ))}

            {error && (
              <div role="alert" className="flex items-center gap-2.5 bg-red-50 border border-red-200 dark:bg-red-950/30 dark:border-red-900/50 rounded-xl px-3.5 py-2.5">
                <AlertCircle className="w-4 h-4 text-red-500 shrink-0" />
                <p className="text-sm text-red-600 dark:text-red-400">{error}</p>
              </div>
            )}

            <button
              type="submit"
              disabled={saving}
              className="w-full flex items-center justify-center gap-2 bg-brand-red hover:bg-red-700 active:bg-red-800 disabled:opacity-60 disabled:cursor-not-allowed text-white font-black text-base py-3.5 rounded-2xl transition shadow-lg shadow-red-500/20 mt-2"
            >
              {saving ? <Loader2 className="w-5 h-5 animate-spin" /> : <>Update password <ChevronRight size={18} /></>}
            </button>
          </form>
        )}
      </div>
    </div>
  )
}
