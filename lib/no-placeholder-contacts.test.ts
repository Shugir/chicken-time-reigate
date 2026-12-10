import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

/**
 * Receipts, storefront pages and emails read contact details from store_settings. A
 * hardcoded placeholder (the old 01737 000 000, a made-up street, a fake VAT Reg) must
 * never ship again. Form `placeholder=` hints and tests are allowed.
 */
const FAKE = [/01737 000 000/, /12 High Street/, /85 High Street/, /VAT Reg: GB 000/]

function files(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) files(p, out)
    else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(p)
  }
  return out
}

describe('no placeholder contact details in shipped code', () => {
  const all = ['app', 'components', 'lib'].flatMap((d) => files(join(process.cwd(), d)))
  it.each(FAKE.map((re) => [re.source, re]))('%s', (_src, re) => {
    const hits = all.filter((f) => readFileSync(f, 'utf8').split('\n')
      .some((line) => re.test(line) && !/placeholder[=:]/.test(line)))
    expect(hits).toEqual([])
  })
})
