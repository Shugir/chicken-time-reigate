import { expect, it } from 'vitest'
import { sendNotice } from './send-notice'

const none = { emails_unconfirmed: 0 }

it('says how an email pass ended, whatever happened', () => {
  expect(sendNotice({ sent: 1, failed: 0 }, none)).toEqual({ ok: true, text: '1 email sent.' })
  expect(sendNotice({ sent: 0, failed: 1, error: 'Domain not verified' }, none)).toEqual({
    ok: false, text: '1 could not be sent. Use “Resume emails” to try them again. The mail service said: Domain not verified',
  })
  expect(sendNotice({ sent: 29, failed: 1 }, none).text).toMatch(/^29 sent\. 1 could not be sent/)
  expect(sendNotice({ sent: 1, failed: 0 }, { emails_unconfirmed: 2 })).toMatchObject({ ok: false, text: expect.stringContaining('did not confirm 2') })
  expect(sendNotice({ sent: 0, failed: 0 }, none)).toMatchObject({ ok: false, text: expect.stringContaining('unsubscribed') })
})
