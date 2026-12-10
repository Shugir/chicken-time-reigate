import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import path from 'node:path'

const root = path.resolve(__dirname, '..', '..')

function routeFiles(dir: string): string[] {
  const abs = path.join(root, dir)
  return readdirSync(abs).flatMap((name) => {
    const p = path.join(abs, name)
    if (statSync(p).isDirectory()) return routeFiles(path.join(dir, name))
    return name === 'route.ts' ? [path.join(dir, name)] : []
  })
}

// Static sweep: a new Reports or Expenses route cannot ship without the Reports gate.
describe('every /api/admin/reports/** and /api/admin/expenses/** handler requires Reports', () => {
  const files = [...routeFiles('app/api/admin/reports'), ...routeFiles('app/api/admin/expenses')]

  it('finds the routes', () => {
    expect(files.length).toBeGreaterThanOrEqual(3)
  })

  for (const file of files) {
    it(file, () => {
      const src = readFileSync(path.join(root, file), 'utf8')
      expect(src).toContain("from '@/lib/reports/require-reports'")
      const handlers = [...src.matchAll(/export async function (GET|POST|PUT|PATCH|DELETE)\b[\s\S]*?\n}/g)]
      expect(handlers.length).toBeGreaterThan(0)
      for (const [body, method] of handlers) {
        // The gate must be the first await in the handler, before any query.
        const firstAwait = body.match(/await\s+([\w.]+)\(/)?.[1]
        expect(firstAwait, `${file} ${method}`).toBe('requireReports')
      }
    })
  }
})
