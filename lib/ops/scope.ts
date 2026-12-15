// Which cross-board links a Kitchen or Dispatch board shows.
//
// Inside /ops (the installed CT Kitchen app) the OpsBoard tabs already switch boards, and
// any link to /kitchen, /admin/dispatch or /admin leaves the app's manifest scope, which
// an installed PWA opens in a browser bar. So inside /ops there are none. Visited
// directly, the boards keep their links exactly as before.

export type BoardLink = 'dispatch' | 'kitchen' | 'admin'

export function isOpsPath(pathname: string | null | undefined): boolean {
  return pathname === '/ops' || Boolean(pathname?.startsWith('/ops/'))
}

export function boardNavLinks(board: 'kitchen' | 'dispatch', pathname: string | null | undefined): BoardLink[] {
  if (isOpsPath(pathname)) return []
  return board === 'kitchen' ? ['dispatch', 'admin'] : ['admin', 'kitchen']
}
