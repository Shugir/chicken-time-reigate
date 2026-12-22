// Voucher codes: 11 cryptographically random digits plus a Luhn check digit, so a
// mistyped code is caught in the browser and at the API edge before any database read.

/** The Luhn check digit for a string of digits that does not include it yet. */
export function luhnCheckDigit(body: string): string {
  let sum = 0
  for (let i = 0; i < body.length; i++) {
    // The digit next to the check digit is doubled, then every second one leftwards.
    let digit = Number(body[body.length - 1 - i])
    if (i % 2 === 0) {
      digit *= 2
      if (digit > 9) digit -= 9
    }
    sum += digit
  }
  return String((10 - (sum % 10)) % 10)
}

export function generateVoucherCode(): string {
  let body = ''
  while (body.length < 11) {
    // Bytes from 250 up are thrown away: keeping them would favour digits 0 to 5.
    for (const byte of crypto.getRandomValues(new Uint8Array(16))) {
      if (byte < 250 && body.length < 11) body += String(byte % 10)
    }
  }
  return body + luhnCheckDigit(body)
}

/** The 12 bare digits of a typed, pasted or scanned code, or null when it cannot be real. */
export function parseVoucherCode(input: string | null | undefined): string | null {
  const compact = String(input ?? '').replace(/[\s-]/g, '')
  if (!/^[0-9]{12}$/.test(compact)) return null
  return luhnCheckDigit(compact.slice(0, 11)) === compact[11] ? compact : null
}

/** "482910537741" as "4829-1053-7741". Also masks a code that is still being typed. */
export function formatVoucherCode(code: string): string {
  return (code.replace(/\D/g, '').slice(0, 12).match(/.{1,4}/g) ?? []).join('-')
}
