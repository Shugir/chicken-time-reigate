import SignInForm from '@/components/auth/SignInForm'
import { staffAppOf } from '@/lib/auth/after-sign-in'
import { safeNextPath } from '@/lib/safe-next'

export default async function SignInPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { next } = await searchParams
  return <SignInForm app={staffAppOf(safeNextPath(Array.isArray(next) ? next[0] : next))} />
}
