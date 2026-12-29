import { expect, it, vi } from 'vitest'
import { createBrevo } from '../../src/modules/auth/brevo.js'

const settings = { BREVO_SENDER_EMAIL: 'owner@example.com', BREVO_API_KEY: 'synthetic-key-only' }
const origin = 'https://careerforge-rahul.netlify.app'
const token = 'ab'.repeat(32)
const recipient = 'student@example.com'
type Transport = (url: string, init: RequestInit) => Promise<Response>

it('checks the exact active sender without sending mail', async () => {
  const transport = vi.fn<Transport>()
  const mail = createBrevo(settings, transport)
  for (const active of [true, false]) {
    transport.mockResolvedValueOnce(Response.json({ senders: [
      { email: recipient, active: true }, { email: settings.BREVO_SENDER_EMAIL, active },
    ] }))
    expect(await mail.checkSender()).toBe(active ? 'active' : 'inactive')
  }
  transport.mockResolvedValueOnce(new Response(null, { status: 401 }))
  expect(await mail.checkSender()).toBe('denied')
  transport.mockRejectedValueOnce(new Error('sensitive'))
  expect(await mail.checkSender()).toBe('unavailable')
  for (const [url, init] of transport.mock.calls) {
    expect(url).toBe('https://api.brevo.com/v3/senders')
    expect(init.method).toBe('GET')
    expect(init.body).toBeUndefined()
    expect(init.redirect).toBe('error')
  }
})

it('rejects missing credentials, untrusted hosts and invalid delivery inputs', async () => {
  const transport = vi.fn<Transport>()
  expect(() => createBrevo({ ...settings, BREVO_API_KEY: '' }, transport)).toThrow()
  const mail = createBrevo(settings, transport)
  expect(() => mail.verificationDelivery(origin + '.invalid')).toThrow()
  const send = mail.verificationDelivery(origin)
  await expect(send('invalid', token)).rejects.toThrow()
  await expect(send(recipient, 'invalid')).rejects.toThrow()
  expect(transport).not.toHaveBeenCalled()
})

it('sends a single fragment link to the intended recipient over HTTPS', async () => {
  const transport = vi.fn<Transport>().mockResolvedValue(Response.json({ messageId: 'id' }, { status: 201 }))
  await createBrevo(settings, transport).verificationDelivery(origin)(recipient, token)
  expect(transport).toHaveBeenCalledOnce()
  const call = transport.mock.calls[0]
  if (!call) throw Error('Missing simulated request')
  const [url, init] = call
  expect(url).toBe('https://api.brevo.com/v3/smtp/email')
  expect(init.redirect).toBe('error')
  expect(init.signal).toBeInstanceOf(AbortSignal)
  expect(new Headers(init.headers).get('api-key')).toBe(settings.BREVO_API_KEY)
  const body = JSON.parse(String(init.body))
  expect(body.to).toEqual([{ email: recipient }])
  expect(body.textContent).toContain(origin + '/verify-email#token=' + token)
  expect(init.body).not.toContain(settings.BREVO_API_KEY)
})

it('suppresses transport errors, rejected sends and missing receipts', async () => {
  const transport = vi.fn<Transport>()
    .mockRejectedValueOnce(new Error(token))
    .mockResolvedValueOnce(new Response(token, { status: 429 }))
    .mockResolvedValueOnce(Response.json({}, { status: 201 }))
  const send = createBrevo(settings, transport).verificationDelivery(origin)
  for (let i = 0; i < 3; i++) {
    await expect(send(recipient, token)).rejects.toThrow(/^Verification delivery failed$/)
  }
})
