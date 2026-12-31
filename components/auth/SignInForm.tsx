'use client'

import { useState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { supabase } from '@/lib/supabase-browser'
import { Mail, Lock, Eye, EyeOff, ChevronRight, ArrowLeft, Loader2, AlertCircle } from 'lucide-react'
import Image from 'next/image'
import toast from 'react-hot-toast'
import { ThemeToggle } from '@/components/ThemeToggle'
import { safeNextPath, withNext } from '@/lib/safe-next'
import { afterSignIn, type StaffApp } from '@/lib/auth/after-sign-in'
import { PWA_APPS } from '@/lib/pwa/apps'
import { currentInstallPlatform } from '@/lib/pwa/install-platform'
import { brandLogo, DEFAULT_BRAND_WORDMARK } from '@/lib/brand-logo'
import { useBrandLogo } from '@/lib/use-brand-logo'

// Read in event handlers only (never during render), so no useSearchParams/Suspense boundary is needed
const nextPath = () => safeNextPath(new URLSearchParams(window.location.search).get('next'))

const SOCIAL_SIGN_IN = process.env.NEXT_PUBLIC_SOCIAL_SIGN_IN === 'true'

/** `app`: the staff app being signed in to. It shows its name and no way out to the public site. */
export default function SignInForm({ app }: { app: StaffApp | null }) {
  const router = useRouter()
  const [showPassword, setShowPassword] = useState(false)
  const [email, setEmail]               = useState('')
  const [password, setPassword]         = useState('')
  const [loading, setLoading]           = useState(false)
  const [oauthLoading, setOauthLoading] = useState<string | null>(null)
  const [error, setError]               = useState<string | null>(null)
  const logoUrl                         = useBrandLogo()

  // /auth/callback sends failed Google/Facebook sign-ins back here with ?error=oauth
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('error') === 'oauth') {
      toast.error('Sign-in didn’t complete. Please try again.', { id: 'oauth-error' })
    }
  }, [])

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setLoading(true)
    setError(null)
    const { error: authError } = await supabase.auth.signInWithPassword({ email, password })
    if (authError) {
      setError('Invalid email or password.')
      toast.error('Invalid email or password.')
      setLoading(false)
      return
    }
    const res = await fetch('/api/auth/role')
    const { isStaff, isDriver } = await res.json().catch(() => ({ isStaff: false, isDriver: false }))
    router.push(afterSignIn({ next: nextPath(), isStaff, isDriver, installed: currentInstallPlatform() === 'standalone' }))
    router.refresh()
  }

  async function handleOAuth(provider: 'google' | 'facebook') {
    setOauthLoading(provider)
    setError(null)
    await supabase.auth.signInWithOAuth({
      provider,
      options: { redirectTo: `${window.location.origin}${withNext('/auth/callback', window.location.search)}` },
    })
  }

  return (
    <div data-staff-sign-in={app ?? undefined} className={`${app ? 'h-dvh' : 'h-[calc(100dvh-4rem)]'} flex overflow-hidden`}>

      {/* ── Left panel — brand imagery ── */}
      <div className="hidden lg:flex lg:w-1/2 relative flex-col justify-between p-12 overflow-hidden">
        <div className="absolute inset-0 bg-brand-dark" />
        <div
          className="absolute inset-0"
          style={{
            background:
              'radial-gradient(ellipse 110% 80% at 60% 110%, rgba(228,0,43,0.45) 0%, rgba(255,80,0,0.15) 40%, transparent 65%),' +
              'radial-gradient(ellipse 80% 60% at 20% -10%, rgba(255,199,44,0.08) 0%, transparent 50%)',
          }}
        />
        <div
          className="absolute inset-0 opacity-[0.03]"
          style={{
            backgroundImage:
              'repeating-linear-gradient(0deg,#fff,#fff 1px,transparent 1px,transparent 60px),' +
              'repeating-linear-gradient(90deg,#fff,#fff 1px,transparent 1px,transparent 60px)',
          }}
        />
        <div className="relative z-10">
          {app ? <span /> : <Link
            href="/"
            className="inline-flex items-center gap-2 text-white/40 hover:text-white/80 text-xs font-semibold tracking-wider uppercase transition-colors"
          >
            <ArrowLeft size={14} /> Back to site
          </Link>}
        </div>
        <div className="relative z-10 flex flex-col gap-8">
          <Image
            src={brandLogo(logoUrl, DEFAULT_BRAND_WORDMARK)}
            alt="New Chicken Time"
            width={960}
            height={200}
            className="w-full h-auto drop-shadow-2xl"
            unoptimized={!!logoUrl}
          />
          <div>
            <h2 className="font-heading font-black text-white text-5xl leading-tight">
              The best<br />
              <span className="text-brand-red">crispy chicken</span><br />
              in Reigate.
            </h2>
            <p className="text-white/50 text-base mt-5 leading-relaxed max-w-xs">
              Fresh birds every morning. Cooked the moment you order. No shortcuts, ever.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {['🌟 4.9 Rating', '🚚 25 min delivery', '🔥 Cooked to order'].map((t) => (
              <span
                key={t}
                className="bg-white/[0.07] border border-white/10 text-white/60 text-xs font-semibold px-3 py-1.5 rounded-full"
              >
                {t}
              </span>
            ))}
          </div>
        </div>
        <div className="relative z-10">
          <p className="text-white/20 text-xs">© {new Date().getFullYear()} New Chicken Time</p>
        </div>
      </div>

      {/* ── Right panel — form ── */}
      <div className="w-full lg:w-1/2 grid place-items-center bg-white dark:bg-zinc-950 px-6 sm:px-12 overflow-y-auto">
        <div className="w-full max-w-sm py-10">

          <div className="lg:hidden flex items-center justify-between mb-8">
            {app ? <span /> : <Link
              href="/"
              className="inline-flex items-center gap-1.5 text-gray-400 hover:text-gray-700 dark:text-zinc-500 dark:hover:text-zinc-300 text-xs font-semibold uppercase tracking-wider transition-colors"
            >
              <ArrowLeft size={13} /> Home
            </Link>}
            <ThemeToggle />
          </div>
          <div className="hidden lg:flex justify-end mb-4">
            <ThemeToggle />
          </div>

          <div className="mb-8">
            <h1 className="font-heading font-black text-3xl text-brand-dark dark:text-white">{app ? PWA_APPS[app].name : 'Welcome back'}</h1>
            <p className="text-gray-500 dark:text-zinc-400 text-sm mt-1.5">{app ? 'Staff sign in' : 'Sign in to your New Chicken Time account'}</p>
          </div>

          {/* Google / Facebook sign-in is off until the providers are configured in Supabase.
              Set NEXT_PUBLIC_SOCIAL_SIGN_IN=true to show it again. */}
          {SOCIAL_SIGN_IN && (
            <>
              {/* OAuth — prominent, first */}
              <p className="text-xs text-gray-400 dark:text-zinc-500 text-center mb-3 font-medium">Quick sign in</p>
              <div className="space-y-3 mb-6">
                <button
                  type="button"
                  onClick={() => handleOAuth('google')}
                  disabled={!!oauthLoading || loading}
                  className="w-full flex items-center justify-center gap-3 bg-white hover:bg-gray-50 disabled:opacity-50
                             text-gray-800 font-semibold rounded-2xl py-3.5 text-sm transition
                             border border-gray-200 shadow-sm dark:bg-zinc-900 dark:hover:bg-zinc-800 dark:text-zinc-200 dark:border-zinc-700
                             active:scale-[0.98]"
                >
                  {oauthLoading === 'google' ? (
                    <Loader2 className="w-5 h-5 animate-spin" />
                  ) : (
                    <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none">
                      <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4"/>
                      <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/>
                      <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z" fill="#FBBC05"/>
                      <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335"/>
                    </svg>
                  )}
                  Continue with Google
                </button>

                <button
                  type="button"
                  onClick={() => handleOAuth('facebook')}
                  disabled={!!oauthLoading || loading}
                  className="w-full flex items-center justify-center gap-3 bg-[#1877F2] hover:bg-[#1565D8] disabled:opacity-50
                             text-white font-semibold rounded-2xl py-3.5 text-sm transition shadow-sm
                             active:scale-[0.98]"
                >
                  {oauthLoading === 'facebook' ? (
                    <Loader2 className="w-5 h-5 animate-spin" />
                  ) : (
                    <svg viewBox="0 0 24 24" className="w-5 h-5" fill="white">
                      <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z"/>
                    </svg>
                  )}
                  Continue with Facebook
                </button>
              </div>

              {/* Divider */}
              <div className="flex items-center gap-3 mb-6">
                <div className="flex-1 h-px bg-gray-100 dark:bg-zinc-800" />
                <span className="text-xs text-gray-400 dark:text-zinc-500 font-medium">or sign in with email</span>
                <div className="flex-1 h-px bg-gray-100 dark:bg-zinc-800" />
              </div>
            </>
          )}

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
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  required
                  className="w-full pl-10 pr-4 py-3 rounded-xl border border-gray-200 text-sm text-brand-dark placeholder:text-gray-400 focus:outline-none focus:border-brand-red focus:ring-2 focus:ring-brand-red/10 transition dark:bg-zinc-900 dark:border-zinc-700 dark:text-white dark:placeholder:text-zinc-600"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label htmlFor="password" className="text-xs font-bold text-gray-700 dark:text-zinc-400 uppercase tracking-wider">
                  Password
                </label>
                <Link href="/forgot-password" onClick={(e) => { e.preventDefault(); router.push(withNext('/forgot-password', window.location.search)) }} className="text-xs text-brand-red dark:text-red-400 hover:underline font-semibold">
                  Forgot password?
                </Link>
              </div>
              <div className="relative">
                <Lock size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400 dark:text-zinc-500 pointer-events-none" />
                <input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  required
                  className="w-full pl-10 pr-11 py-3 rounded-xl border border-gray-200 text-sm text-brand-dark placeholder:text-gray-400 focus:outline-none focus:border-brand-red focus:ring-2 focus:ring-brand-red/10 transition dark:bg-zinc-900 dark:border-zinc-700 dark:text-white dark:placeholder:text-zinc-600"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-3.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700 dark:text-zinc-500 dark:hover:text-zinc-300 transition-colors"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>

            {error && (
              <div className="flex items-center gap-2.5 bg-red-50 border border-red-200 dark:bg-red-950/30 dark:border-red-900/50 rounded-xl px-3.5 py-2.5">
                <AlertCircle className="w-4 h-4 text-red-500 shrink-0" />
                <p className="text-sm text-red-600 dark:text-red-400">{error}</p>
              </div>
            )}

            <button
              type="submit"
              disabled={loading || !!oauthLoading}
              className="w-full flex items-center justify-center gap-2 bg-brand-red hover:bg-red-700 active:bg-red-800 disabled:opacity-60 disabled:cursor-not-allowed text-white font-black text-base py-3.5 rounded-2xl transition shadow-lg shadow-red-500/20 mt-2 active:scale-[0.98]"
            >
              {loading ? (
                <Loader2 className="w-5 h-5 animate-spin" />
              ) : (
                <>Sign In <ChevronRight size={18} /></>
              )}
            </button>
          </form>

          {!app && <p className="text-center text-sm text-gray-500 dark:text-zinc-500 mt-6">
            Don&apos;t have an account?{' '}
            <Link
              href="/sign-up"
              onClick={(e) => { e.preventDefault(); router.push(withNext('/sign-up', window.location.search)) }}
              className="text-brand-red dark:text-red-400 font-bold hover:underline"
            >
              Sign up free
            </Link>
          </p>}
        </div>
      </div>
    </div>
  )
}
