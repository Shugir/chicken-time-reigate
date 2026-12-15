import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { boardNavLinks, isOpsPath } from './scope'

describe('board links inside the installed CT Kitchen app (/ops)', () => {
  it('shows no Dispatch Board, Kitchen or Admin links inside /ops', () => {
    expect(boardNavLinks('kitchen', '/ops')).toEqual([])
    expect(boardNavLinks('dispatch', '/ops')).toEqual([])
  })

  it('keeps them exactly as before on /kitchen and /admin/dispatch', () => {
    expect(boardNavLinks('kitchen', '/kitchen')).toEqual(['dispatch', 'admin'])
    expect(boardNavLinks('dispatch', '/admin/dispatch')).toEqual(['admin', 'kitchen'])
  })

  it('matches /ops itself and below it only', () => {
    expect(isOpsPath('/ops')).toBe(true)
    expect(isOpsPath('/ops/anything')).toBe(true)
    expect(isOpsPath('/opsx')).toBe(false)
    expect(isOpsPath('/admin/dispatch')).toBe(false)
    expect(isOpsPath(null)).toBe(false)
  })

  // The boards render these links themselves; each one must be gated by boardNavLinks.
  it.each([
    ['app/kitchen/page.tsx', "boardNavLinks('kitchen'", ['/admin/dispatch', '/admin/redirect']],
    ['app/admin/dispatch/page.tsx', "boardNavLinks('dispatch'", ['href="/admin"', 'href="/kitchen"']],
  ] as const)('%s gates every out-of-scope link', (rel, call, hrefs) => {
    const src = readFileSync(join(process.cwd(), rel), 'utf8')
    expect(src).toContain(call)
    for (const href of hrefs) {
      for (const at of [...src.matchAll(new RegExp(href.replace(/[/"]/g, '\\$&'), 'g'))].map((m) => m.index ?? 0)) {
        // The nearest preceding JSX condition guarding this link uses navLinks.
        expect(src.slice(Math.max(0, at - 400), at)).toMatch(/navLinks\.includes\('(dispatch|admin|kitchen)'\)/)
      }
    }
  })
})
