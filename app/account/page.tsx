import { Suspense } from 'react'
import AccountPage from '@/components/account/AccountPage'
import StaffAreas from '@/components/account/StaffAreas'

/**
 * /account?tab=… — the hub reads its tab from the URL, and useSearchParams needs
 * a Suspense boundary, so the client component is mounted inside one here.
 */
export default function Page() {
  return (
    <>
    <Suspense><StaffAreas /></Suspense>
    <Suspense
      fallback={
        <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
          <div className="h-52 animate-pulse rounded-3xl bg-zinc-200 dark:bg-white/[0.06]" />
        </div>
      }
    >
      <AccountPage />
    </Suspense>
    </>
  )
}
