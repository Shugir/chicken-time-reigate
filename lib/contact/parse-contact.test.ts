import { describe, it, expect } from 'vitest'
import { parseContactMessage } from './parse-contact'

const valid = { name: ' Sam ', email: 'sam@b.test', subject: 'General Enquiry', message: 'Hello' }

describe('parseContactMessage', () => {
  it('accepts and trims a complete message', () => {
    expect(parseContactMessage(valid)).toEqual({
      ok: true,
      message: { name: 'Sam', email: 'sam@b.test', subject: 'General Enquiry', message: 'Hello' },
    })
  })

  it('rejects a missing field', () => {
    expect(parseContactMessage({ ...valid, message: '  ' })).toMatchObject({ ok: false })
  })

  it('rejects an invalid email', () => {
    expect(parseContactMessage({ ...valid, email: 'not-an-email' })).toMatchObject({ ok: false })
  })

  it('rejects line breaks in fields that reach email headers', () => {
    expect(parseContactMessage({ ...valid, subject: 'Hi\nBcc: x@y.z' })).toMatchObject({ ok: false })
  })

  it('rejects an overlong message and a non-object body', () => {
    expect(parseContactMessage({ ...valid, message: 'x'.repeat(5001) })).toMatchObject({ ok: false })
    expect(parseContactMessage(null)).toMatchObject({ ok: false })
  })
})
