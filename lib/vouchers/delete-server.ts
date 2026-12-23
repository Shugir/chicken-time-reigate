import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { refuse } from './admin-route'
import { isUuid } from './campaign'
import { parseVoucherCode } from './code'
import { blockedMessage, type DeleteBlock, type DeleteKind } from './deletion'

const BLOCKS: Record<string, DeleteBlock> = { VA008: 'in_checkout', VA009: 'signup_offer' }

/**
 * Deletes the record, or with `preview` only says what that would do. One database call, so
 * it happens completely or not at all. Callers must have checked for an owner or admin.
 */
export async function deleteRecord(kind: DeleteKind, ref: string, preview = false): Promise<Response> {
  const missing = refuse(404, `${kind[0].toUpperCase()}${kind.slice(1)} not found.`)
  const key = kind === 'voucher' ? parseVoucherCode(ref) : isUuid(ref) ? ref : null
  if (!key) return missing
  const { data, error } = await supabaseAdmin.rpc('delete_voucher_record', { p_kind: kind, p_ref: key, p_preview: preview })
  if (error && BLOCKS[error.code]) return refuse(409, blockedMessage(kind, BLOCKS[error.code]))
  if (error) throw error
  return data ? NextResponse.json(data) : missing
}
