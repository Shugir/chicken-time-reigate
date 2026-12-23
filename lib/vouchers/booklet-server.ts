import { supabaseAdmin } from '@/lib/supabase-admin'
import type { Booklet, BookletInput, BookletSlot } from './booklet'

export async function loadBooklets(): Promise<Booklet[]> {
  const { data, error } = await supabaseAdmin
    .from('voucher_booklets')
    .select('*, voucher_booklet_slots(campaign_id, slot_order, label, start_offset_days, duration_days), voucher_batches(count)')
    .is('deleted_at', null).is('voucher_batches.deleted_at', null)
    .order('created_at', { ascending: false })
  if (error) throw error
  return (data ?? []).map(({ voucher_booklet_slots, voucher_batches, ...booklet }) => ({
    ...booklet, batches: voucher_batches?.[0]?.count ?? 0,
    slots: [...(voucher_booklet_slots as (BookletSlot & { slot_order: number })[])].sort((a, b) => a.slot_order - b.slot_order),
  }))
}

/** Writes the booklet and its vouchers together. `id` comes back null when the booklet to edit is gone. */
export async function saveBooklet(id: string | null, { slots, ...booklet }: BookletInput): Promise<{ ok: true; id: string | null } | { ok: false; error: string }> {
  const { data, error } = await supabaseAdmin.rpc('save_voucher_booklet', { p_id: id, p_booklet: booklet, p_slots: slots })
  if (error?.code === '23503') return { ok: false, error: 'One of those campaigns no longer exists.' }
  if (error) throw error
  return { ok: true, id: data as string | null }
}
