'use client'

import { useRouter } from 'next/navigation'
import { supabase } from '@/lib/supabase-browser'
import { signInTo } from '@/lib/safe-next'
import { LogOut } from 'lucide-react'

/**
 * `compact` renders the icon-only 44px target used by the phone/tablet admin top
 * bar; the sidebar keeps the full labelled button.
 */
export default function SignOutButton({ compact = false }: { compact?: boolean }) {
  const router = useRouter()

  async function handleSignOut() {
    await supabase.auth.signOut()
    router.push(signInTo('/admin'))
    router.refresh()
  }

  if (compact) {
    return (
      <button
        onClick={handleSignOut}
        aria-label="Sign out"
        title="Sign out"
        className="h-11 w-11 shrink-0 inline-flex items-center justify-center rounded-xl text-zinc-400 hover:text-red-400 hover:bg-red-500/10 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red"
      >
        <LogOut className="w-4 h-4" aria-hidden="true" />
      </button>
    )
  }

  return (
    <button
      onClick={handleSignOut}
      className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-zinc-500 hover:text-red-400 hover:bg-red-500/10 transition-colors"
    >
      <LogOut className="w-3.5 h-3.5" />
      Sign Out
    </button>
  )
}
