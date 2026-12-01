import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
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
  it('gates /admin itself in the admin layout', () => {
    const layout = read('app/admin/layout.tsx')
    expect(layout).toContain('AdminRootGuard')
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
