import type { Metadata } from 'next'
import { getUserPermissions } from '@/lib/get-user-permissions'
import { initialOpsView, opsAccess } from '@/lib/ops/access'
import OpsBoard from '@/components/ops/OpsBoard'

export const metadata: Metadata = { title: 'Kitchen & Dispatch', robots: { index: false, follow: false } }

export default async function OpsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  // The layout has already refused anyone without a board; this only picks which one opens.
  const access = opsAccess(await getUserPermissions())
  if (access.status !== 200) return null
  const { view } = await searchParams
  return <OpsBoard views={access.views} initial={initialOpsView(access.views, view)} />
}
