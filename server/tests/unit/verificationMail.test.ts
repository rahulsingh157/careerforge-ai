import { expect, it, vi } from 'vitest'
import { createDevelopmentMailer, type MailTransport } from '../../src/modules/auth/verificationMail.js'

const origin = 'http://localhost:5173'
const email = 'Owner@example.com'
const settings = {
  CAREERFORGE_DEV_EMAIL: 'resend',
  CAREERFORGE_DEV_RECIPIENT: email,
  RESEND_API_KEY: 're_synthetic_test_only',
}
const token = 'ab'.repeat(32)

it('requires development mode, explicit settings and a trusted loopback origin', () => {
  const transport = vi.fn<MailTransport>()
  for (const mode of ['test', 'production']) {
    expect(() => createDevelopmentMailer(mode, origin, settings, transport))
      .toThrow('Invalid development email configuration')
  }
  for (const url of ['https://other.invalid', origin + '/extra', 'http://localhost@other.invalid']) {
    expect(() => createDevelopmentMailer('development', url, settings, transport))
      .toThrow('Invalid development email configuration')
  }
  for (const key of Object.keys(settings)) {
    expect(() => createDevelopmentMailer('development', origin, { ...settings, [key]: '' }, transport))
      .toThrow('Invalid development email configuration')
  }
  expect(transport).not.toHaveBeenCalled()
})

it('rejects a different recipient or malformed token before transport', async () => {
  const transport = vi.fn<MailTransport>()
  const mailer = createDevelopmentMailer('development', origin, settings, transport)
  await expect(mailer.send('owner@example.com', token)).rejects.toThrow('Verification delivery refused')
  await expect(mailer.send(email, 'invalid')).rejects.toThrow('Verification delivery refused')
  expect(transport).not.toHaveBeenCalled()
})

it('sends only to the configured owner with a fragment link and bounded request', async () => {
  const transport = vi.fn<MailTransport>().mockResolvedValue(Response.json({ id: 'fixture' }))
  const mailer = createDevelopmentMailer('development', origin, settings, transport)
  await mailer.send(email, token)
  expect(transport).toHaveBeenCalledOnce()
  const call = transport.mock.calls[0]
  if (!call) throw new Error('Missing simulated request')
  const [url, init] = call
  expect(url).toBe('https://api.resend.com/emails')
  expect(init.method).toBe('POST')
  expect(init.redirect).toBe('error')
  expect(init.signal).toBeInstanceOf(AbortSignal)
  expect(new Headers(init.headers).get('Authorization')).toBe('Bearer ' + settings.RESEND_API_KEY)
  if (typeof init.body !== 'string') throw new Error('Missing message')
  expect(init.body).not.toContain(settings.RESEND_API_KEY)
  const message: unknown = JSON.parse(init.body)
  expect(message).toMatchObject({
    to: [email],
    text: expect.stringContaining(origin + '/verify-email#token=' + token),
  })
})

it('suppresses transport errors, unsuccessful responses and missing receipts', async () => {
  const transport = vi.fn<MailTransport>()
    .mockRejectedValueOnce(new Error('synthetic-private-details'))
    .mockResolvedValueOnce(new Response('synthetic-private-details', { status: 429 }))
    .mockResolvedValueOnce(Response.json({}))
  const mailer = createDevelopmentMailer('development', origin, settings, transport)
  for (let i = 0; i < 3; i++) {
    await expect(mailer.send(email, token)).rejects.toThrow(/^Verification delivery failed$/u)
  }
})
