'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowLeft, Mail, Loader2, AlertCircle, CheckCircle2, ChevronRight } from 'lucide-react'
import { supabase } from '@/lib/supabase-browser'
import { ThemeToggle } from '@/components/ThemeToggle'
import { withNext } from '@/lib/safe-next'
import { RESET_SENT_MESSAGE, resetRedirectUrl } from '@/lib/auth/password-reset'

export default function ForgotPasswordPage() {
  const router = useRouter()
  const [email, setEmail]     = useState('')
  const [loading, setLoading] = useState(false)
  const [sent, setSent]       = useState(false)
  const [error, setError]     = useState<string | null>(null)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setLoading(true)
    setError(null)
    const { error: resetError } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: resetRedirectUrl(window.location.origin),
    })
    setLoading(false)
    // Only a rate limit is worth telling the user about; "no such user" must look like success.
    if (resetError?.status === 429) {
      setError('Too many requests. Please wait a minute and try again.')
      return
    }
    setSent(true)
  }

  return (
    <div className="min-h-[calc(100dvh-4rem)] grid place-items-center bg-white dark:bg-zinc-950 px-6 sm:px-12">
      <div className="w-full max-w-sm py-10">
        <div className="flex items-center justify-between mb-8">
          <Link
            href="/sign-in"
            onClick={(e) => { e.preventDefault(); router.push(withNext('/sign-in', window.location.search)) }}
            className="inline-flex items-center gap-1.5 min-h-11 text-gray-400 hover:text-gray-700 dark:text-zinc-500 dark:hover:text-zinc-300 text-xs font-semibold uppercase tracking-wider transition-colors"
          >
            <ArrowLeft size={13} /> Back to sign in
          </Link>
          <ThemeToggle />
        </div>

        <div className="mb-8">
          <h1 className="font-heading font-black text-3xl text-brand-dark dark:text-white">Forgot password</h1>
          <p className="text-gray-500 dark:text-zinc-400 text-sm mt-1.5">
            Enter your email and we will send you a link to set a new password.
          </p>
        </div>

        {sent ? (
          <div role="status" className="flex items-start gap-2.5 bg-green-50 border border-green-200 dark:bg-green-950/30 dark:border-green-900/50 rounded-xl px-3.5 py-3">
            <CheckCircle2 className="w-4 h-4 text-green-600 dark:text-green-400 shrink-0 mt-0.5" />
            <p className="text-sm text-green-700 dark:text-green-300">{RESET_SENT_MESSAGE}</p>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="email" className="text-xs font-bold text-gray-700 dark:text-zinc-400 uppercase tracking-wider">
                Email address
              </label>
              <div className="relative">
                <Mail size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400 dark:text-zinc-500 pointer-events-none" />
                <input
                  id="email"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  required
                  className="w-full pl-10 pr-4 py-3 rounded-xl border border-gray-200 text-sm text-brand-dark placeholder:text-gray-400 focus:outline-none focus:border-brand-red focus:ring-2 focus:ring-brand-red/10 transition dark:bg-zinc-900 dark:border-zinc-700 dark:text-white dark:placeholder:text-zinc-600"
                />
              </div>
            </div>

            {error && (
              <div role="alert" className="flex items-center gap-2.5 bg-red-50 border border-red-200 dark:bg-red-950/30 dark:border-red-900/50 rounded-xl px-3.5 py-2.5">
                <AlertCircle className="w-4 h-4 text-red-500 shrink-0" />
                <p className="text-sm text-red-600 dark:text-red-400">{error}</p>
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full flex items-center justify-center gap-2 bg-brand-red hover:bg-red-700 active:bg-red-800 disabled:opacity-60 disabled:cursor-not-allowed text-white font-black text-base py-3.5 rounded-2xl transition shadow-lg shadow-red-500/20 mt-2"
            >
              {loading ? <Loader2 className="w-5 h-5 animate-spin" /> : <>Send reset link <ChevronRight size={18} /></>}
            </button>
          </form>
        )}
      </div>
    </div>
  )
}
