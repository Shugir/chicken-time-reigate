import { supabaseAdmin } from '@/lib/supabase-admin'
import { ASSIGNMENT_EVENT, driverTopic } from './alerts'

/**
 * Tell each driver's phone its run changed so it refetches at once.
 *
 * Postgres-changes cannot do this: orders RLS hides a `dispatched` row from the driver,
 * so the assignment never reaches their socket. A broadcast needs no RLS and carries no
 * customer data, only "refetch". Best effort: the board's 12s poll is the backstop.
 */
export async function pingDrivers(driverIds: Iterable<string | null | undefined>): Promise<void> {
  const ids = [...new Set([...driverIds].filter((id): id is string => Boolean(id)))]
  await Promise.all(ids.map(async (id) => {
    let ch: ReturnType<typeof supabaseAdmin.channel> | null = null
    try {
      ch = supabaseAdmin.channel(driverTopic(id))
      await ch.httpSend(ASSIGNMENT_EVENT, { at: Date.now() }, { timeout: 3000 })
    } catch {
      // Realtime down: the poll will pick it up.
    } finally {
      if (ch) void supabaseAdmin.removeChannel(ch).catch(() => {})
    }
  }))
}
