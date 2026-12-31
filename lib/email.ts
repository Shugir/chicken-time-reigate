import { Resend } from 'resend'
import { getStoreBasics } from '@/lib/marketing-settings-server'
import { penceToGbp, vatBreakdownGbp, vatDisplay, type VatDisplay } from '@/lib/vat'
import { brandLogo, DEFAULT_EMAIL_LOGO } from '@/lib/brand-logo'
import { buildBookletHtml, emailLogoBox, type EmailBooklet } from '@/lib/vouchers/booklet-email'
import { formatVoucherCode } from '@/lib/vouchers/code'
import { createUnsubscribeToken } from '@/lib/marketing/unsubscribe-token'
import type { OrderReceipt } from '@/lib/orders/email-receipt'

export interface EmailOrderData {
  id: string
  customer_name: string | null
  total_amount: number
  delivery_address: string | null
  receipt: OrderReceipt
}

// Absolute so Gmail and other clients can load the logo and follow the link.
const SITE = 'https://newchickentime.com'
const FROM = 'New Chicken Time <orders@newchickentime.com>'
const SUBJECT = 'Order Confirmed – New Chicken Time'

/** Contact-form submissions go straight to the owner's inbox, not through IONOS forwarding. */
export const CONTACT_INBOX = 'newchickentime@gmail.com'

export function trackingUrl(orderId: string): string {
  return `${SITE}/track/${orderId}`
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/** The store's saved logo (already absolute: Supabase storage), else the bundled email logo. */
export function emailLogoUrl(logoUrl: string | null | undefined): string {
  const src = brandLogo(logoUrl, DEFAULT_EMAIL_LOGO)
  return src.startsWith('/') ? `${SITE}${src}` : src
}

const priceOrFree = (pence: number) => (pence === 0 ? 'Free' : penceToGbp(pence))

/** The rows between the items and the total, as both versions of the email show them. */
function breakdownOf(r: OrderReceipt): { label: string; amount: string; saving?: boolean }[] {
  if (r.lines.length === 0) return []
  return [
    { label: 'Food Subtotal', amount: penceToGbp(r.subtotalPence) },
    ...r.discounts.map((d) => ({ label: d.label, amount: `-${penceToGbp(d.pence)}`, saving: true })),
    ...(r.delivery ? [{ label: r.delivery.label, amount: priceOrFree(r.delivery.pence) }] : []),
    ...(r.otherPence > 0 ? [{ label: 'Other charges', amount: penceToGbp(r.otherPence) }] : []),
  ]
}

const progressLine = (r: OrderReceipt) =>
  `Good news: the kitchen has confirmed your order and is getting it ready. Follow its live progress${r.pickup ? '' : ', from the kitchen to your door,'} on your tracking page.`

function receiptHtml(r: OrderReceipt, vatRow: string): string {
  const row = (left: string, right: string, style: string) => `<tr>
           <td style="${style}text-align:left;vertical-align:top;">${left}</td>
           <td style="${style}text-align:right;vertical-align:top;white-space:nowrap;padding-left:16px;">${right}</td>
         </tr>`
  const details = (list: string[]) => list.map((d) => `<div style="font-size:13px;font-weight:400;color:#6b7280;line-height:1.5;padding-left:14px;">${escapeHtml(d)}</div>`).join('')

  const items = r.lines.map((line) => row(
    `${line.quantity}× ${escapeHtml(line.name)}${details(line.details)}${line.contents.map((c) =>
      `<div style="font-size:13px;font-weight:400;color:#374151;line-height:1.5;padding:3px 0 0 14px;">${c.quantity}× ${escapeHtml(c.name)}${details(c.details)}</div>`).join('')}`,
    priceOrFree(line.pence),
    'font-size:15px;font-weight:700;color:#111827;line-height:1.4;padding:12px 0;border-bottom:1px solid #e5e7eb;',
  )).join('')
  const breakdown = breakdownOf(r).map((b, i) => row(
    escapeHtml(b.label), b.amount, `font-size:14px;color:${b.saving ? '#15803d' : '#374151'};line-height:1.5;padding:${i === 0 ? 14 : 3}px 0 3px;`,
  )).join('')

  return `<table width="100%" cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;margin:0 0 22px;">
         <tr><td colspan="2" style="background:#111;padding:10px 14px;font-size:13px;font-weight:700;color:#fff;border-bottom:3px solid #dc2626;">Your order</td></tr>
         ${items}${breakdown}
         <tr><td colspan="2" style="font-size:0;line-height:0;height:12px;border-bottom:2px solid #111;">&nbsp;</td></tr>
         ${row('Total Paid', `<span style="color:#dc2626;">${penceToGbp(r.totalPence)}</span>`, 'font-size:18px;font-weight:800;color:#111827;padding:12px 0 2px;')}
         ${vatRow}
       </table>`
}

export function buildOrderConfirmedHtml(order: EmailOrderData, phone: string | null, vat: VatDisplay | null = null, logoUrl: string | null = null): string {
  const vatInfo = vatBreakdownGbp(vat, order.total_amount)
  const vatRow = vatInfo
    ? `<tr>
           <td style="font-size:12px;color:#6b7280;padding:2px 0;">${vatInfo.label}</td>
           <td style="font-size:12px;color:#6b7280;padding:2px 0;text-align:right;">${penceToGbp(vatInfo.vatPence)}</td>
         </tr>`
    : ''
  const vatFooter = vatInfo?.numberLine
    ? `<p style="margin:3px 0 0;font-size:12px;color:#9ca3af;">${escapeHtml(vatInfo.numberLine)}</p>`
    : ''
  const ref   = `#${order.id.slice(-6).toUpperCase()}`
  const name  = escapeHtml(order.customer_name ?? 'Valued Customer')
  const track = trackingUrl(order.id)

  const addrLine = order.delivery_address
    ? `<p style="margin:4px 0 0;font-size:13px;color:#6b7280;">${escapeHtml(order.delivery_address)}</p>`
    : ''

  const callLine = phone?.trim()
    ? `Call <strong style="color:#374151;">${escapeHtml(phone.trim())}</strong> or reply to this email.`
    : 'Reply to this email.'

  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"><title>${SUBJECT}</title></head>
<body style="margin:0;padding:0;background:#f3f4f6;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
<table width="100%" cellpadding="0" cellspacing="0" style="padding:40px 16px;">
  <tr><td align="center">
    <table width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#fff;border-radius:12px;overflow:hidden;box-shadow:0 1px 4px rgba(0,0,0,.08);">

      <tr><td style="background:#111;padding:24px 32px;text-align:center;">
        <img src="${escapeHtml(emailLogoUrl(logoUrl))}" width="120" alt="New Chicken Time" style="display:block;margin:0 auto;width:120px;max-width:120px;height:auto;border:0;">
      </td></tr>

      <tr><td style="background:#dc2626;padding:22px 32px;text-align:center;">
        <p style="margin:0;font-size:21px;font-weight:800;color:#fff;">Order Confirmed!</p>
        <p style="margin:4px 0 0;font-size:13px;color:rgba(255,255,255,.85);">Our kitchen has accepted your order.</p>
      </td></tr>

      <tr><td style="padding:28px 32px;">
        <p style="margin:0 0 6px;font-size:16px;color:#111827;">Hi ${name},</p>
        <p style="margin:0 0 22px;font-size:14px;color:#4b5563;line-height:1.7;">${progressLine(order.receipt)}</p>

        <table cellpadding="0" cellspacing="0" style="margin:0 auto 24px;"><tr><td align="center" style="border-radius:8px;background:#dc2626;">
          <a href="${track}" target="_blank" style="display:inline-block;padding:14px 32px;font-size:15px;font-weight:700;color:#fff;text-decoration:none;border-radius:8px;">Track Your Order</a>
        </td></tr></table>

        <div style="background:#f9fafb;border:1px solid #e5e7eb;border-radius:8px;padding:14px 18px;margin-bottom:22px;">
          <p style="margin:0 0 2px;font-size:11px;font-weight:700;color:#9ca3af;text-transform:uppercase;letter-spacing:.5px;">Order Reference</p>
          <p style="margin:0;font-size:20px;font-weight:800;color:#111827;font-family:monospace;">${ref}</p>
          ${addrLine}
        </div>

        ${receiptHtml(order.receipt, vatRow)}

        <p style="margin:0 0 6px;font-size:13px;color:#9ca3af;">Button not working? Open <a href="${track}" style="color:#dc2626;">${track}</a></p>
        <p style="margin:0;font-size:13px;color:#9ca3af;">Questions? ${callLine}</p>
      </td></tr>

      <tr><td style="background:#f9fafb;border-top:1px solid #e5e7eb;padding:18px 32px;text-align:center;">
        <p style="margin:0;font-size:12px;color:#9ca3af;">New Chicken Time &middot; Reigate &middot; Surrey</p>
        <p style="margin:3px 0 0;font-size:12px;color:#9ca3af;">newchickentime.com</p>
        ${vatFooter}
      </td></tr>

    </table>
  </td></tr>
</table>
</body>
</html>`
}

const TEXT_WIDTH = 48

/** The same email for clients that do not show HTML. */
export function buildOrderConfirmedText(order: EmailOrderData, phone: string | null, vat: VatDisplay | null = null): string {
  const r = order.receipt
  const row = (left: string, right: string) => `${left.padEnd(TEXT_WIDTH - right.length - 2)}  ${right}`
  const rule = '-'.repeat(TEXT_WIDTH)
  const vatInfo = vatBreakdownGbp(vat, order.total_amount)

  return [
    'ORDER CONFIRMED - NEW CHICKEN TIME', '',
    `Hi ${order.customer_name ?? 'Valued Customer'},`, '',
    progressLine(r), '',
    `Track your order: ${trackingUrl(order.id)}`, '',
    `Order reference: #${order.id.slice(-6).toUpperCase()}`,
    ...(order.delivery_address ? [order.delivery_address] : []), '',
    rule,
    ...r.lines.flatMap((line) => [
      row(`${line.quantity}× ${line.name}`, priceOrFree(line.pence)),
      ...line.details.map((d) => `   ${d}`),
      ...line.contents.flatMap((c) => [`   ${c.quantity}× ${c.name}`, ...c.details.map((d) => `      ${d}`)]),
    ]),
    ...(r.lines.length > 0 ? [rule] : []),
    ...breakdownOf(r).map((b) => row(b.label, b.amount)),
    row('Total Paid', penceToGbp(r.totalPence)),
    ...(vatInfo ? [row(vatInfo.label, penceToGbp(vatInfo.vatPence))] : []),
    rule, '',
    `Questions? ${phone?.trim() ? `Call ${phone.trim()} or reply to this email.` : 'Reply to this email.'}`, '',
    'New Chicken Time, Reigate, Surrey', 'newchickentime.com',
    ...(vatInfo?.numberLine ? [vatInfo.numberLine] : []),
  ].join('\n')
}

export interface SendOutcome {
  ok: boolean
  id: string | null
  /** No mail key is configured, so nothing was sent. */
  dryRun?: boolean
  /** No clear answer from Resend: it may have gone out. */
  uncertain?: boolean
  /** Why it did not go out, in the mail service's words. */
  error?: string
}

/** A lost connection or server error, or a repeat of a key Resend has already accepted. */
const isUncertain = (error: { name: string; statusCode: number | null }) =>
  error.statusCode === null || error.statusCode >= 500 || /idempoten/.test(error.name)

/** Sends through Resend, or logs a dry run when no key is configured. Never throws; `ok` says whether it went out. */
async function send(label: string, message: Parameters<Resend['emails']['send']>[0], idempotencyKey?: string): Promise<SendOutcome> {
  try {
    const apiKey = process.env.RESEND_API_KEY
    if (!apiKey) {
      console.log(`📧  [EMAIL DRY-RUN — set RESEND_API_KEY to send] ${label} → ${String(message.to)}: ${message.subject}`)
      return { ok: false, id: null, dryRun: true }
    }
    // Resend reports most failures in the result rather than by throwing.
    const { data, error } = await new Resend(apiKey).emails.send(message, idempotencyKey ? { idempotencyKey } : undefined)
    if (error) console.error(`[email] Resend rejected ${label}:`, error)
    if (error) return { ok: false, id: null, uncertain: isUncertain(error), error: error.message }
    return { ok: true, id: data?.id ?? null }
  } catch (err) {
    console.error(`[email] Failed to send ${label}:`, err)
    return { ok: false, id: null, uncertain: true }
  }
}

/** How long an unsubscribe link keeps working after the offer it came with has ended. */
const UNSUBSCRIBE_GRACE_MS = 365 * 86_400_000

/**
 * Sends a marketing email, with the one-click unsubscribe headers Gmail and Yahoo require
 * (RFC 8058). `html` is given the link its footer must show. Every promotional email goes
 * through here; whether the customer agreed to it is the caller's job to check.
 *
 * `offerEndsAt` dates the link. It must come from the offer, not the clock: a retry has to
 * repeat the same message exactly, or Resend rejects its idempotency key.
 */
async function sendPromotion(
  label: string, to: { email: string; userId: string }, offerEndsAt: string, subject: string,
  html: (unsubscribeUrl: string) => string, idempotencyKey?: string,
): Promise<SendOutcome> {
  const token = createUnsubscribeToken(to.userId, new Date(Date.parse(offerEndsAt) + UNSUBSCRIBE_GRACE_MS))
  return send(label, {
    from:    FROM,
    replyTo: 'contact@newchickentime.com',
    to:      [to.email],
    subject,
    html:    html(`${SITE}/unsubscribe?token=${token}`),
    headers: {
      'List-Unsubscribe': `<${SITE}/api/unsubscribe?token=${token}>`,
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    },
  }, idempotencyKey)
}

/** The one customer email per order, sent when the kitchen accepts it. */
export async function sendOrderConfirmedEmail(
  order: EmailOrderData,
  recipientEmail: string | null,
): Promise<void> {
  if (!recipientEmail) return
  const basics = await getStoreBasics()
  await send(`order confirmation ${order.id}`, {
    from:    FROM,
    replyTo: 'contact@newchickentime.com',
    to:      [recipientEmail],
    subject: SUBJECT,
    html:    buildOrderConfirmedHtml(order, basics.contact_phone, vatDisplay(basics), basics.logo_url),
    text:    buildOrderConfirmedText(order, basics.contact_phone, vatDisplay(basics)),
  })
}

export interface ContactMessage {
  name: string
  email: string
  subject: string
  message: string
}

export function buildContactHtml(m: ContactMessage): string {
  return `<p><strong>From:</strong> ${escapeHtml(m.name)} &lt;${escapeHtml(m.email)}&gt;</p>
<p><strong>Subject:</strong> ${escapeHtml(m.subject)}</p>
<p style="white-space:pre-wrap;">${escapeHtml(m.message)}</p>
<hr><p style="color:#9ca3af;font-size:12px;">Sent from the newchickentime.com contact form. Reply to answer the customer directly.</p>`
}

export interface StaffAddedMessage {
  name: string | null
  roleLabel: string
  portalLabel: string
  portalPath: string
}

export function buildStaffAddedHtml(m: StaffAddedMessage): string {
  const portal = `${SITE}${m.portalPath}`
  const signIn = `${SITE}/sign-in`
  return `<p>Hi ${escapeHtml(m.name?.trim() || 'there')},</p>
<p>You have been added as staff (<strong>${escapeHtml(m.roleLabel)}</strong>) at New Chicken Time.</p>
<p>Open the ${escapeHtml(m.portalLabel)}: <a href="${portal}">${portal}</a></p>
<p>Sign in at <a href="${signIn}">${signIn}</a> with your existing email and password. Forgotten it? Use Forgot Password: <a href="${SITE}/forgot-password">${SITE}/forgot-password</a></p>
<p>Your customer account and past orders are unchanged.</p>
<hr><p style="color:#9ca3af;font-size:12px;">New Chicken Time &middot; Reigate &middot; Surrey</p>`
}

/** Sent when an existing customer account is promoted to staff. */
export async function sendStaffAddedEmail(to: string, m: StaffAddedMessage): Promise<void> {
  await send(`staff added ${to}`, {
    from:    FROM,
    replyTo: 'contact@newchickentime.com',
    to:      [to],
    subject: 'You have been added as staff – New Chicken Time',
    html:    buildStaffAddedHtml(m),
  })
}

/** A /contact form submission, delivered to the owner with Reply-To set to the customer. */
export async function sendContactEmail(m: ContactMessage): Promise<void> {
  await send('contact form', {
    from:    FROM,
    replyTo: m.email,
    to:      [CONTACT_INBOX],
    subject: `Contact form: ${m.subject} – ${m.name}`,
    html:    buildContactHtml(m),
  })
}

export interface EmailVoucher {
  userId: string
  name: string | null
  code: string
  title: string
  subtitle: string | null
  minOrderPence: number
  expiresAt: string
}

const WELCOME = {
  heading: 'Your welcome voucher',
  intro: 'Thanks for joining New Chicken Time. Here is a voucher for your first order. It is saved in your account too.',
  why: 'You received this because you created a New Chicken Time account.',
}
const GIFT = {
  heading: 'A voucher for you',
  intro: 'Here is a voucher from New Chicken Time. It is saved in your account too.',
  why: 'You received this because you have a New Chicken Time account.',
}

export function buildVoucherHtml(v: EmailVoucher, logoUrl: string | null, copy: typeof WELCOME, unsubscribeUrl: string): string {
  // Opens the shop with the voucher already loaded.
  const useIt = `${SITE}/?voucher=${v.code}`
  const expires = new Date(v.expiresAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/London' })
  const terms = [
    v.minOrderPence > 0 ? `Minimum spend £${(v.minOrderPence / 100).toFixed(2)}.` : '',
    `Valid until ${expires}.`,
    'Sign in to the account this email was sent to when you order.',
  ].filter(Boolean).join(' ')

  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"><title>${copy.heading}</title></head>
<body style="margin:0;padding:0;background:#f3f4f6;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
<table width="100%" cellpadding="0" cellspacing="0" style="padding:40px 16px;">
  <tr><td align="center">
    <table width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#fff;border-radius:12px;overflow:hidden;">
      <tr><td bgcolor="#111111" style="background:#111111;padding:12px 32px;text-align:center;">
        ${emailLogoBox(emailLogoUrl(logoUrl))}
      </td></tr>
      <tr><td style="background:#dc2626;padding:26px 32px;text-align:center;">
        <p style="margin:0;font-size:26px;font-weight:800;color:#fff;">${escapeHtml(v.title)}</p>
        ${v.subtitle ? `<p style="margin:6px 0 0;font-size:14px;color:#fff;">${escapeHtml(v.subtitle)}</p>` : ''}
      </td></tr>
      <tr><td style="padding:28px 32px;">
        <p style="margin:0 0 6px;font-size:16px;color:#111827;">Hi ${escapeHtml(v.name?.trim() || 'there')},</p>
        <p style="margin:0 0 22px;font-size:14px;color:#4b5563;line-height:1.7;">${copy.intro}</p>
        <div style="border:2px dashed #dc2626;border-radius:8px;padding:16px;text-align:center;margin-bottom:22px;">
          <p style="margin:0;font-size:24px;font-weight:800;color:#111827;font-family:monospace;letter-spacing:1px;">${formatVoucherCode(v.code)}</p>
        </div>
        <table cellpadding="0" cellspacing="0" style="margin:0 auto 22px;"><tr><td align="center" style="border-radius:8px;background:#dc2626;">
          <a href="${useIt}" target="_blank" style="display:inline-block;padding:14px 32px;font-size:15px;font-weight:700;color:#fff;text-decoration:none;border-radius:8px;">Order with this voucher</a>
        </td></tr></table>
        <p style="margin:0;font-size:13px;color:#6b7280;line-height:1.6;">${terms}</p>
      </td></tr>
      <tr><td style="background:#f9fafb;border-top:1px solid #e5e7eb;padding:18px 32px;text-align:center;">
        <p style="margin:0;font-size:12px;color:#6b7280;">New Chicken Time &middot; Reigate &middot; Surrey</p>
        <p style="margin:6px 0 0;font-size:12px;color:#6b7280;line-height:1.6;">${copy.why} <a href="${unsubscribeUrl}" style="color:#6b7280;text-decoration:underline;">Unsubscribe from voucher emails</a></p>
      </td></tr>
    </table>
  </td></tr>
</table>
</body>
</html>`
}

/** The signup voucher. Reports whether it went out, so the caller can try again later. */
export async function sendWelcomeVoucherEmail(to: string, voucher: EmailVoucher): Promise<SendOutcome> {
  const basics = await getStoreBasics()
  return sendPromotion('welcome voucher', { email: to, userId: voucher.userId }, voucher.expiresAt,
    `${voucher.title} – your New Chicken Time welcome voucher`,
    (unsubscribeUrl) => buildVoucherHtml(voucher, basics.logo_url, WELCOME, unsubscribeUrl))
}

/** A voucher issued by staff. The key stops Resend delivering a repeated request twice (for 24 hours). */
export async function sendVoucherEmail(to: string, voucher: EmailVoucher, idempotencyKey: string): Promise<SendOutcome> {
  const basics = await getStoreBasics()
  return sendPromotion('voucher', { email: to, userId: voucher.userId }, voucher.expiresAt,
    `${voucher.title} – a voucher from New Chicken Time`,
    (unsubscribeUrl) => buildVoucherHtml(voucher, basics.logo_url, GIFT, unsubscribeUrl), idempotencyKey)
}

/** A booklet: every voucher the customer was given, in one email. */
export async function sendBookletEmail(to: string, booklet: EmailBooklet & { userId: string }, idempotencyKey: string): Promise<SendOutcome> {
  const basics = await getStoreBasics()
  const lastDay = booklet.strips.map((s) => s.expiresAt).reduce((a, b) => (Date.parse(a) > Date.parse(b) ? a : b))
  return sendPromotion('voucher booklet', { email: to, userId: booklet.userId }, lastDay,
    `${booklet.cover.title} – vouchers from New Chicken Time`,
    (unsubscribeUrl) => buildBookletHtml(booklet, emailLogoUrl(basics.logo_url), unsubscribeUrl), idempotencyKey)
}
