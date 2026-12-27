import { resetRedirectUrl } from '@/lib/auth/password-reset'
import { customerChangeRoute, ok, recordAction } from '@/lib/customers/admin-route'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { refuse } from '@/lib/vouchers/admin-route'

/** Emails the customer a link to choose a new password. Staff never see the link. */
export const POST = customerChangeRoute<{ id: string }>(async ({ request, perms, customer }) => {
  if (!customer.email) return refuse(422, 'This customer has no email address.')
  await recordAction(perms, customer.id, 'password_reset')
  const { error } = await supabaseAdmin.auth.resetPasswordForEmail(customer.email, {
    redirectTo: resetRedirectUrl(request.headers.get('origin') ?? request.nextUrl.origin),
  })
  if (error?.status === 429) return refuse(429, 'A reset email was sent a moment ago. Wait a minute and try again.')
  if (error) throw error
  return ok()
})
