// Sets a known local-only password on the e2e fixture accounts so Playwright can
// sign in. These are throwaway accounts that exist only in the local Supabase stack.
import { createClient } from '@supabase/supabase-js'
import { readFileSync } from 'node:fs'

const env = {}
for (const line of readFileSync('.env.local', 'utf8').split(/\r?\n/)) {
  const m = line.match(/^([A-Z0-9_]+)\s*=\s*(.*)$/)
  if (m) env[m[1]] = m[2].trim().replace(/^['"]|['"]$/g, '')
}

const db = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY)
const PASSWORD = 'local-e2e-only'

for (const email of ['kitchen-e2e@chickentime.local', 'customer-e2e@chickentime.local', 'admin-e2e@chickentime.local']) {
  const { data: list } = await db.auth.admin.listUsers()
  const user = list.users.find((u) => u.email === email)
  if (!user) {
    console.log(`${email}: MISSING`)
    continue
  }
  const { error } = await db.auth.admin.updateUserById(user.id, { password: PASSWORD })
  console.log(`${email}: ${error ? 'FAILED ' + error.message : 'password set'}`)
}
