import { describe, it, expect } from 'vitest'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { adminEntryDecision } from '@/lib/admin/entry-access'

const root = path.resolve(__dirname, '..', '..')
const read = (p: string) => readFileSync(path.join(root, p), 'utf8')

const staff = (permissions: string[]) => ({ permissions, isOwner: false })
const owner = (permissions: string[] = []) => ({ permissions, isOwner: true })

describe('adminEntryDecision', () => {
  it('shows the menu manager only to staff who may open it', () => {
    expect(adminEntryDecision(staff(['MenuManager']))).toEqual({ type: 'menu' })
    // Owners hold everything.
    expect(adminEntryDecision(owner())).toEqual({ type: 'menu' })
  })

  it('turns a menu-less back-office visitor away without fetching the menu', () => {
    // The crash being fixed: a Kitchen-only account reached /admin, the menu API answered
    // 403 {error}, and the page called .filter on that object.
    expect(adminEntryDecision(staff(['Kitchen', 'Dashboard']))).toEqual({ type: 'denied', back: '/admin/dashboard' })
    expect(adminEntryDecision(staff(['Fleet']))).toEqual({ type: 'denied', back: '/admin/dashboard' })
    expect(adminEntryDecision(staff([]))).toEqual({ type: 'denied', back: '/admin/dashboard' })
  })

  it('sends a driver back to their board rather than the admin index', () => {
    expect(adminEntryDecision(staff(['Driver']))).toEqual({ type: 'denied', back: '/driver/dashboard' })
    // A driver who somehow also holds a menu-ish permission keeps the menu, not the board.
    expect(adminEntryDecision(staff(['Driver', 'MenuManager']))).toEqual({ type: 'menu' })
  })

  it('denies a signed-out visitor', () => {
    expect(adminEntryDecision(null)).toEqual({ type: 'denied', back: '/sign-in' })
  })
})

describe('admin / driver route wiring', () => {
  // The guard has to run above the page so the crashing client page never mounts.
  it('gates /admin itself, and no other page, on the menu permission', () => {
    expect(read('app/admin/page.tsx')).toContain('<AdminRootGuard><MenuManager /></AdminRootGuard>')
    // In the shared layout it locked staff without MenuManager out of every admin page.
    expect(read('app/admin/layout.tsx')).not.toMatch(/AdminRootGuard|AccessDenied/)
  })

  // The shared layout checks nothing, so a page without its own check is open to any customer.
  const pages = readdirSync(path.join(root, 'app/admin'), { recursive: true, encoding: 'utf8' })
    .map((p) => p.replaceAll('\\', '/')).filter((p) => p.endsWith('page.tsx'))
  it.each(pages)('checks permission for app/admin/%s', (page) => {
    const files = [`app/admin/${page}`]
    for (let dir = path.posix.dirname(page); dir !== '.'; dir = path.posix.dirname(dir)) files.push(`app/admin/${dir}/layout.tsx`)
    const source = files.filter((f) => existsSync(path.join(root, f))).map(read).join('\n')
    // /admin/redirect shows nothing: it only sends people on.
    expect(source).toMatch(page === 'redirect/page.tsx' ? /if \(!perms\) redirect\(/ : /!hasPermission\(perms, |<AdminRootGuard>/)
  })

  it('sends staff with any one page permission somewhere they may open, not back to sign-in', () => {
    const inSidebar = [...read('components/admin/admin-sidebar.tsx').matchAll(/permission: '(\w+)'/g)].map((m) => m[1])
    expect(inSidebar.length).toBeGreaterThan(10)
    const redirect = read('app/admin/redirect/page.tsx')
    expect(inSidebar.filter((p) => !redirect.includes(`permission: '${p}'`))).toEqual([])
  })

  it('does not fetch the menu list before the permission check has decided', () => {
    const guard = read('components/admin/admin-root-guard.tsx')
    expect(guard).toContain('adminEntryDecision')
    expect(guard).toContain('AccessDenied')
  })

  it('/driver redirects to the driver dashboard instead of 404', () => {
    const page = read('app/driver/page.tsx')
    expect(page).toMatch(/redirect\(\s*['"]\/driver\/dashboard['"]\s*\)/)
  })
})
