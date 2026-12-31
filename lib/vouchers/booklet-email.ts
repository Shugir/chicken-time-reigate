// The booklet email. Pure, so the builder can preview exactly what will be sent.
// lib/email.ts sends it, with the unsubscribe link and headers.

import { escapeHtml } from '@/lib/utils/escape-html'
import { STANDARD_TERMS, themeColor, validityText, voucherUrl, type BookletCover, type Strip } from './booklet'
import { formatVoucherCode } from './code'

export interface EmailBooklet { name: string | null; cover: BookletCover; strips: Strip[] }

/**
 * The logo in its dark box, because it is partly white. The box is drawn as well as set as the
 * background, so it survives printing without backgrounds. Mail apps that drop the drawing
 * still have the background.
 */
export const emailLogoBox = (src: string) => `<div style="position:relative;display:inline-block;overflow:hidden;padding:12px 16px;background:#111111;border-radius:12px;print-color-adjust:exact;-webkit-print-color-adjust:exact;">
          <svg aria-hidden="true" width="100%" height="100%" style="position:absolute;top:0;left:0;"><rect width="100%" height="100%" fill="#111111"/></svg>
          <img src="${escapeHtml(src)}" width="120" alt="New Chicken Time" style="position:relative;display:block;margin:0 auto;width:120px;max-width:120px;height:auto;border:0;">
        </div>`

export function buildBookletHtml({ name, cover, strips }: EmailBooklet, logoSrc: string, unsubscribeUrl: string): string {
  const color = themeColor(cover.theme_key)
  // Compared with each other and not with today, so a retry builds the same email.
  const first = Math.min(...strips.map((s) => Date.parse(s.validFrom)))
  const ukDay = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'Europe/London' })

  const card = (s: Strip) => `
        <table width="100%" cellpadding="0" cellspacing="0" style="border:2px dashed ${color};border-radius:10px;margin:0 0 18px;"><tr><td style="padding:20px 18px;text-align:center;">
          ${s.badge ? `<p style="margin:0 0 8px;"><span style="display:inline-block;background:#111827;color:#fff;font-size:12px;font-weight:700;letter-spacing:1px;padding:4px 10px;border-radius:4px;">${escapeHtml(s.badge)}</span></p>` : ''}
          <p style="margin:0;font-size:30px;line-height:1.15;font-weight:800;color:${color};">${escapeHtml(s.value)}</p>
          ${s.title ? `<p style="margin:6px 0 0;font-size:16px;font-weight:700;color:#111827;">${escapeHtml(s.title)}</p>` : ''}
          ${s.subtitle ? `<p style="margin:4px 0 0;font-size:14px;color:#4b5563;">${escapeHtml(s.subtitle)}</p>` : ''}
          ${Date.parse(s.validFrom) > first ? `<p style="margin:10px 0 0;font-size:14px;font-weight:700;color:#111827;">Unlocks ${ukDay(s.validFrom)}</p>` : ''}
          <p style="margin:6px 0 0;font-size:14px;color:#111827;">${validityText(s)}</p>
          <p style="margin:4px 0 0;font-size:13px;color:#6b7280;line-height:1.5;">${escapeHtml(s.rules)}</p>
          <p style="margin:14px 0;font-size:22px;font-weight:800;color:#111827;font-family:monospace;letter-spacing:1px;">${formatVoucherCode(s.code)}</p>
          <table cellpadding="0" cellspacing="0" style="margin:0 auto;"><tr><td align="center" style="border-radius:8px;background:${color};">
            <a href="${voucherUrl(s.code)}" target="_blank" style="display:inline-block;padding:14px 28px;font-size:15px;font-weight:700;color:#fff;text-decoration:none;border-radius:8px;">Apply Offer Now</a>
          </td></tr></table>
        </td></tr></table>`

  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"><title>${escapeHtml(cover.title)}</title></head>
<body style="margin:0;padding:0;background:#f3f4f6;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
<table width="100%" cellpadding="0" cellspacing="0" style="padding:24px 12px;">
  <tr><td align="center">
    <table width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#fff;border-radius:12px;overflow:hidden;">
      <tr><td bgcolor="#111111" style="background:#111111;padding:8px 24px;text-align:center;">
        ${emailLogoBox(logoSrc)}
      </td></tr>
      <tr><td style="background:${color};padding:26px 24px;text-align:center;">
        ${cover.headline_savings_text ? `<p style="margin:0 0 10px;"><span style="display:inline-block;background:#fff;color:${color};font-size:15px;font-weight:800;padding:5px 12px;border-radius:4px;">${escapeHtml(cover.headline_savings_text)}</span></p>` : ''}
        <p style="margin:0;font-size:28px;line-height:1.2;font-weight:800;color:#fff;">${escapeHtml(cover.title)}</p>
        ${cover.subtitle ? `<p style="margin:8px 0 0;font-size:15px;color:#fff;">${escapeHtml(cover.subtitle)}</p>` : ''}
      </td></tr>
      <tr><td style="padding:26px 20px 10px;">
        <p style="margin:0 0 6px;font-size:16px;color:#111827;">Hi ${escapeHtml(name?.trim() || 'there')},</p>
        <p style="margin:0 0 22px;font-size:14px;color:#4b5563;line-height:1.7;">Here are your vouchers from New Chicken Time. They are saved in your account too. Sign in to the account this email was sent to when you order.</p>
${strips.map(card).join('')}
        <p style="margin:0 0 16px;font-size:12px;color:#6b7280;line-height:1.6;">${escapeHtml(cover.footer_terms ?? STANDARD_TERMS)}</p>
      </td></tr>
      <tr><td style="background:#f9fafb;border-top:1px solid #e5e7eb;padding:18px 24px;text-align:center;">
        <p style="margin:0;font-size:12px;color:#6b7280;">New Chicken Time &middot; Reigate &middot; Surrey</p>
        <p style="margin:6px 0 0;font-size:12px;color:#6b7280;line-height:1.6;">You received this because you have a New Chicken Time account. <a href="${unsubscribeUrl}" style="color:#6b7280;text-decoration:underline;">Unsubscribe from voucher emails</a></p>
      </td></tr>
    </table>
  </td></tr>
</table>
</body>
</html>`
}
