'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { withNext } from '@/lib/safe-next'
import { supabase } from '@/lib/supabase-browser'
import { Mail, Lock, Eye, EyeOff, User, Phone, MapPin, Search, ChevronRight, ArrowLeft, Loader2, AlertCircle, CheckCircle2 } from 'lucide-react'
import Image from 'next/image'
import toast from 'react-hot-toast'
import { ThemeToggle } from '@/components/ThemeToggle'
import { buildSignUpMetadata, validateSignUpDetails } from '@/lib/account/sign-up'
import { normalizePostcode } from '@/lib/account/address-book'
import { brandLogo, DEFAULT_BRAND_WORDMARK } from '@/lib/brand-logo'
import { useBrandLogo } from '@/lib/use-brand-logo'

const SOCIAL_SIGN_IN = process.env.NEXT_PUBLIC_SOCIAL_SIGN_IN === 'true'

export default function SignUpPage() {
  const router = useRouter()
  const logoUrl = useBrandLogo()
  const [showPassword, setShowPassword]           = useState(false)
  const [showConfirmPassword, setShowConfirmPassword] = useState(false)
  const [name, setName]                           = useState('')
  const [phone, setPhone]                         = useState('')
  // The delivery address is optional here: it makes the first checkout instant, and a
  // customer without it can add one from /account later.
  const [addressLine1, setAddressLine1]           = useState('')
  const [city, setCity]                           = useState('')
  const [county, setCounty]                       = useState('')
  const [postcode, setPostcode]                   = useState('')
  const [label, setLabel]                         = useState('Home')
  const [lookupLoading, setLookupLoading]         = useState(false)
  const [showAddress, setShowAddress]             = useState(false)
  const [email, setEmail]                         = useState('')
  const [password, setPassword]                   = useState('')
  const [confirmPassword, setConfirmPassword]     = useState('')
  // Must start unticked: under UK GDPR a pre-ticked box is not consent.
  const [marketingOptIn, setMarketingOptIn]       = useState(false)
  const [loading, setLoading]                     = useState(false)
  const [oauthLoading, setOauthLoading]           = useState<string | null>(null)
  const [error, setError]                         = useState<string | null>(null)
  const [success, setSuccess]                     = useState(false)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    if (password !== confirmPassword) {
      setError('Passwords do not match.')
      return
    }

    // The same rules the trigger and checkout rely on, checked before the account exists.
    const details = validateSignUpDetails({
      fullName: name,
      phone,
      addressLine1: showAddress ? addressLine1 : null,
      city: showAddress ? city : null,
      county: showAddress ? county : null,
      postcode: showAddress ? postcode : null,
      label,
    })
    if (!details.ok) {
      setError(details.error)
      toast.error(details.error)
      return
    }

    setLoading(true)
    // When sign-up started from a page like the customizer, the confirmation email
    // lands on sign-in with that page as `next`. Without one, Supabase's Site URL applies as before.
    const signInAfter = withNext('/sign-in', window.location.search)
    const { error: authError } = await supabase.auth.signUp({
      email,
      password,
      options: {
        // Read by the handle_new_user trigger, which creates the profile and the first
        // saved address. Both flows (instant login and email confirmation) land the same
        // rows because the write happens on the user row, not in this page.
        data: buildSignUpMetadata(details.value, marketingOptIn),
        ...(signInAfter !== '/sign-in' && { emailRedirectTo: `${window.location.origin}${signInAfter}` }),
      },
    })
    if (authError) {
      setError(authError.message)
      toast.error(authError.message)
      setLoading(false)
      return
    }
    setSuccess(true)
    setLoading(false)
  }

  async function handleOAuth(provider: 'google' | 'facebook') {
    setOauthLoading(provider)
    setError(null)
    await supabase.auth.signInWithOAuth({
      provider,
      options: { redirectTo: `${window.location.origin}${withNext('/auth/callback', window.location.search)}` },
    })
  }

  /**
   * Postcode lookup, the same public service checkout uses: fills town and county so the
   * customer only has to type the house number. Manual entry always stays available.
   */
  async function handlePostcodeLookup() {
    const pc = normalizePostcode(postcode).replace(/\s/g, '')
    if (!pc) { toast.error('Enter a postcode first'); return }
    setLookupLoading(true)
    try {
      const res = await fetch(`https://api.postcodes.io/postcodes/${encodeURIComponent(pc)}`)
      const data = await res.json()
      if (data.status !== 200) { toast.error('Could not find that postcode - please check it'); return }
      const r = data.result
      setCity((prev) => prev || r.parish || r.admin_ward || r.admin_district || '')
      setCounty((prev) => prev || r.admin_county || '')
    } catch {
      toast.error('Could not look up that postcode - please type the address')
    } finally {
      setLookupLoading(false)
    }
  }

  if (success) {
    return (
      <div className="h-[calc(100dvh-4rem)] flex items-center justify-center bg-white dark:bg-zinc-950 px-4">
        <div className="w-full max-w-sm text-center">
          <CheckCircle2 className="w-12 h-12 text-green-500 mx-auto mb-4" />
          <h2 className="font-heading font-black text-2xl text-brand-dark dark:text-white mb-2">Check your email</h2>
          <p className="text-sm text-gray-500 dark:text-zinc-400 mb-6">
            We sent a confirmation link to{' '}
            <span className="font-semibold text-brand-dark dark:text-white">{email}</span>.
            Click it to activate your account.
          </p>
          <Link
            href="/sign-in"
            onClick={(e) => { e.preventDefault(); router.push(withNext('/sign-in', window.location.search)) }}
            className="text-sm text-brand-red dark:text-red-400 font-bold hover:underline"
          >
            Back to Sign In
          </Link>
        </div>
      </div>
    )
  }

  return (
    <div className="h-[calc(100dvh-4rem)] flex overflow-hidden">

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
          <Link
            href="/"
            className="inline-flex items-center gap-2 text-white/40 hover:text-white/80 text-xs font-semibold tracking-wider uppercase transition-colors"
          >
            <ArrowLeft size={14} /> Back to site
          </Link>
        </div>
        <div className="relative z-10 flex flex-col gap-8">
          <Image src={brandLogo(logoUrl, DEFAULT_BRAND_WORDMARK)} alt="New Chicken Time" width={960} height={200} className="w-full h-auto drop-shadow-2xl" unoptimized={!!logoUrl} />
          <div>
            <h2 className="font-heading font-black text-white text-5xl leading-tight">
              Join the<br />
              <span className="text-brand-red">New Chicken Time</span><br />
              family.
            </h2>
            <p className="text-white/50 text-base mt-5 leading-relaxed max-w-xs">
              Order faster, track your favourites, and never miss a deal again.
            </p>
          </div>
          <div className="flex flex-col gap-3">
            {[
              { icon: '⚡', text: 'Faster checkout every time' },
              { icon: '❤️', text: 'Save your favourite orders' },
              { icon: '🎁', text: 'Exclusive member deals' },
            ].map(({ icon, text }) => (
              <div key={text} className="flex items-center gap-3">
                <span className="text-base">{icon}</span>
                <span className="text-white/60 text-sm font-medium">{text}</span>
              </div>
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
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 text-gray-400 hover:text-gray-700 dark:text-zinc-500 dark:hover:text-zinc-300 text-xs font-semibold uppercase tracking-wider transition-colors"
            >
              <ArrowLeft size={13} /> Home
            </Link>
            <ThemeToggle />
          </div>
          <div className="hidden lg:flex justify-end mb-4">
            <ThemeToggle />
          </div>

          <div className="mb-8">
            <h1 className="font-heading font-black text-3xl text-brand-dark dark:text-white">Create account</h1>
            <p className="text-gray-500 dark:text-zinc-400 text-sm mt-1.5">Join New Chicken Time — it&apos;s free</p>
          </div>

          {/* Google / Facebook sign-in is off until the providers are configured in Supabase.
              Set NEXT_PUBLIC_SOCIAL_SIGN_IN=true to show it again. */}
          {SOCIAL_SIGN_IN && (
            <>
              {/* OAuth — prominent, first */}
              <p className="text-xs text-gray-400 dark:text-zinc-500 text-center mb-3 font-medium">Quick sign up</p>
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
                <span className="text-xs text-gray-400 dark:text-zinc-500 font-medium">or sign up with email</span>
                <div className="flex-1 h-px bg-gray-100 dark:bg-zinc-800" />
              </div>
            </>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="name" className="text-xs font-bold text-gray-700 dark:text-zinc-400 uppercase tracking-wider">
                Full name
              </label>
              <div className="relative">
                <User size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400 dark:text-zinc-500 pointer-events-none" />
                <input
                  id="name"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Your name"
                  autoComplete="name"
                  required
                  className="w-full pl-10 pr-4 py-3 rounded-xl border border-gray-200 text-sm text-brand-dark placeholder:text-gray-400 focus:outline-none focus:border-brand-red focus:ring-2 focus:ring-brand-red/10 transition dark:bg-zinc-900 dark:border-zinc-700 dark:text-white dark:placeholder:text-zinc-600"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="phone" className="text-xs font-bold text-gray-700 dark:text-zinc-400 uppercase tracking-wider">
                Phone number
              </label>
              <div className="relative">
                <Phone size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400 dark:text-zinc-500 pointer-events-none" />
                <input
                  id="phone"
                  type="tel"
                  inputMode="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="07700 900000"
                  autoComplete="tel"
                  required
                  className="w-full pl-10 pr-4 py-3 rounded-xl border border-gray-200 text-sm text-brand-dark placeholder:text-gray-400 focus:outline-none focus:border-brand-red focus:ring-2 focus:ring-brand-red/10 transition dark:bg-zinc-900 dark:border-zinc-700 dark:text-white dark:placeholder:text-zinc-600"
                />
              </div>
              <p className="text-[11px] text-gray-400 dark:text-zinc-500">The driver calls this if they cannot find you.</p>
            </div>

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
              <label htmlFor="password" className="text-xs font-bold text-gray-700 dark:text-zinc-400 uppercase tracking-wider">
                Password
              </label>
              <div className="relative">
                <Lock size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400 dark:text-zinc-500 pointer-events-none" />
                <input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Min. 8 characters"
                  required
                  minLength={8}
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

            <div className="space-y-1.5">
              <label htmlFor="confirm-password" className="text-xs font-bold text-gray-700 dark:text-zinc-400 uppercase tracking-wider">
                Confirm password
              </label>
              <div className="relative">
                <Lock size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400 dark:text-zinc-500 pointer-events-none" />
                <input
                  id="confirm-password"
                  type={showConfirmPassword ? 'text' : 'password'}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Repeat your password"
                  required
                  className="w-full pl-10 pr-11 py-3 rounded-xl border border-gray-200 text-sm text-brand-dark placeholder:text-gray-400 focus:outline-none focus:border-brand-red focus:ring-2 focus:ring-brand-red/10 transition dark:bg-zinc-900 dark:border-zinc-700 dark:text-white dark:placeholder:text-zinc-600"
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPassword((v) => !v)}
                  className="absolute right-3.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700 dark:text-zinc-500 dark:hover:text-zinc-300 transition-colors"
                  aria-label={showConfirmPassword ? 'Hide password' : 'Show password'}
                >
                  {showConfirmPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>

            {/* Optional: the address that fills the first checkout by itself. */}
            <div className="rounded-xl border border-gray-200 dark:border-zinc-700 overflow-hidden">
              <button
                type="button"
                onClick={() => setShowAddress((v) => !v)}
                aria-expanded={showAddress}
                aria-controls="signup-address"
                className="flex w-full items-center justify-between gap-2 px-3.5 py-3 text-left text-xs font-bold uppercase tracking-wider text-gray-700 transition-colors hover:bg-gray-50 dark:text-zinc-400 dark:hover:bg-zinc-900"
              >
                <span className="inline-flex items-center gap-2">
                  <MapPin size={14} className="text-brand-red" aria-hidden="true" />
                  Delivery address <span className="font-medium normal-case tracking-normal text-gray-400">(optional)</span>
                </span>
                <ChevronRight size={14} className={`transition-transform ${showAddress ? 'rotate-90' : ''}`} aria-hidden="true" />
              </button>

              {showAddress && (
                <div id="signup-address" className="space-y-3 border-t border-gray-100 px-3.5 py-3.5 dark:border-zinc-800">
                  <div className="space-y-1.5">
                    <label htmlFor="signup-postcode" className="text-xs font-bold text-gray-700 dark:text-zinc-400 uppercase tracking-wider">
                      Postcode
                    </label>
                    <div className="flex gap-2">
                      <input
                        id="signup-postcode"
                        type="text"
                        inputMode="text"
                        autoComplete="postal-code"
                        value={postcode}
                        onChange={(e) => setPostcode(e.target.value.toUpperCase())}
                        placeholder="RH2 9AE"
                        className="min-w-0 flex-1 rounded-xl border border-gray-200 px-3.5 py-2.5 text-sm uppercase text-brand-dark placeholder:normal-case placeholder:text-gray-400 focus:outline-none focus:border-brand-red focus:ring-2 focus:ring-brand-red/10 transition dark:bg-zinc-900 dark:border-zinc-700 dark:text-white dark:placeholder:text-zinc-600"
                      />
                      <button
                        type="button"
                        onClick={handlePostcodeLookup}
                        disabled={lookupLoading}
                        className="inline-flex min-h-[42px] shrink-0 items-center justify-center gap-1.5 rounded-xl bg-zinc-900 px-3.5 text-xs font-semibold text-white transition-colors hover:bg-black disabled:opacity-60 dark:bg-white dark:text-brand-dark dark:hover:bg-zinc-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red"
                      >
                        {lookupLoading ? <Loader2 size={13} className="animate-spin" aria-hidden="true" /> : <Search size={13} aria-hidden="true" />}
                        Look up
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="signup-address1" className="text-xs font-bold text-gray-700 dark:text-zinc-400 uppercase tracking-wider">
                      Address
                    </label>
                    <input
                      id="signup-address1"
                      type="text"
                      autoComplete="address-line1"
                      value={addressLine1}
                      onChange={(e) => setAddressLine1(e.target.value)}
                      placeholder="12 Bell Street"
                      className="w-full rounded-xl border border-gray-200 px-3.5 py-2.5 text-sm text-brand-dark placeholder:text-gray-400 focus:outline-none focus:border-brand-red focus:ring-2 focus:ring-brand-red/10 transition dark:bg-zinc-900 dark:border-zinc-700 dark:text-white dark:placeholder:text-zinc-600"
                    />
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <label htmlFor="signup-city" className="text-xs font-bold text-gray-700 dark:text-zinc-400 uppercase tracking-wider">
                        Town / City
                      </label>
                      <input
                        id="signup-city"
                        type="text"
                        autoComplete="address-level2"
                        value={city}
                        onChange={(e) => setCity(e.target.value)}
                        placeholder="Reigate"
                        className="w-full rounded-xl border border-gray-200 px-3.5 py-2.5 text-sm text-brand-dark placeholder:text-gray-400 focus:outline-none focus:border-brand-red focus:ring-2 focus:ring-brand-red/10 transition dark:bg-zinc-900 dark:border-zinc-700 dark:text-white dark:placeholder:text-zinc-600"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label htmlFor="signup-county" className="text-xs font-bold text-gray-700 dark:text-zinc-400 uppercase tracking-wider">
                        County
                      </label>
                      <input
                        id="signup-county"
                        type="text"
                        autoComplete="address-level1"
                        value={county}
                        onChange={(e) => setCounty(e.target.value)}
                        placeholder="Surrey"
                        className="w-full rounded-xl border border-gray-200 px-3.5 py-2.5 text-sm text-brand-dark placeholder:text-gray-400 focus:outline-none focus:border-brand-red focus:ring-2 focus:ring-brand-red/10 transition dark:bg-zinc-900 dark:border-zinc-700 dark:text-white dark:placeholder:text-zinc-600"
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="signup-label" className="text-xs font-bold text-gray-700 dark:text-zinc-400 uppercase tracking-wider">
                      Address label
                    </label>
                    <select
                      id="signup-label"
                      value={label}
                      onChange={(e) => setLabel(e.target.value)}
                      className="w-full rounded-xl border border-gray-200 px-3.5 py-2.5 text-sm text-brand-dark focus:outline-none focus:border-brand-red focus:ring-2 focus:ring-brand-red/10 transition dark:bg-zinc-900 dark:border-zinc-700 dark:text-white"
                    >
                      <option value="Home">Home</option>
                      <option value="Work">Work</option>
                      <option value="Other">Other</option>
                    </select>
                  </div>
                </div>
              )}
            </div>

            <label className="flex min-h-11 cursor-pointer items-start gap-3 py-1 text-sm leading-relaxed text-gray-600 dark:text-zinc-300">
              <input
                type="checkbox"
                checked={marketingOptIn}
                onChange={(e) => setMarketingOptIn(e.target.checked)}
                className="mt-0.5 h-5 w-5 shrink-0 accent-brand-red focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red focus-visible:ring-offset-2 dark:focus-visible:ring-offset-zinc-950"
              />
              Send me exclusive New Chicken Time voucher codes and savings booklets by email (unsubscribe anytime).
            </label>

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
                <>Create Account <ChevronRight size={18} /></>
              )}
            </button>

            <p className="text-xs text-gray-400 dark:text-zinc-500 text-center leading-relaxed">
              By signing up you agree to our{' '}
              <Link href="/terms" className="text-brand-red dark:text-red-400 hover:underline">Terms</Link>
              {' '}and{' '}
              <Link href="/privacy" className="text-brand-red dark:text-red-400 hover:underline">Privacy Policy</Link>.
            </p>
          </form>

          <p className="text-center text-sm text-gray-500 dark:text-zinc-500 mt-6">
            Already have an account?{' '}
            <Link
              href="/sign-in"
              onClick={(e) => { e.preventDefault(); router.push(withNext('/sign-in', window.location.search)) }}
              className="text-brand-red dark:text-red-400 font-bold hover:underline"
            >
              Sign in
            </Link>
          </p>
        </div>
      </div>
    </div>
  )
}
