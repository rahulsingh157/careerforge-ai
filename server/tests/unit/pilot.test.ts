import { expect, it, vi } from 'vitest'
import { createBrevo } from '../../src/modules/auth/brevo.js'
import { invitedAddresses, pilotOrigin, restrictPilot } from '../../src/modules/auth/pilot.js'

const origin = 'https://careerforge-check.onrender.com'
const settings = {
  NODE_ENV: 'production', CAREERFORGE_PILOT: 'invited', RENDER_EXTERNAL_URL: origin,
  CORS_ORIGIN: origin, BREVO_SENDER_EMAIL: 'sender@example.com', BREVO_API_KEY: 'synthetic-key-only',
}

it('pins hosted email links to the configured Render service', async () => {
  const send = vi.fn(async (_url: string, _init: RequestInit) =>
    Response.json({ messageId: 'fixture' }, { status: 201 }))
  const mail = createBrevo(settings, send)
  expect(() => mail.verificationDelivery('https://another.onrender.com')).toThrow()
  await mail.verificationDelivery(origin)('pilot@example.com', 'ab'.repeat(32))
  expect(send.mock.calls[0]?.[1].body).toContain(origin + '/verify-email#token=')
})

it('rejects mixed development settings, non-HTTPS hosts and origin mismatches', () => {
  expect(pilotOrigin(settings)).toBe(origin)
  for (const extra of [
    { CORS_ORIGIN: 'https://other.onrender.com' },
    { CAREERFORGE_DEV_EMAIL: 'resend' },
    { NODE_ENV: 'development' },
    { CAREERFORGE_PILOT: '' },
    { CORS_ORIGIN: 'http://demo.onrender.com', RENDER_EXTERNAL_URL: 'http://demo.onrender.com' },
  ]) expect(() => pilotOrigin({ ...settings, ...extra })).toThrow()
})

it('requires a small explicit invitation list', () => {
  for (const value of [undefined, '', '*', 'broken', 'one@example.com,',
    Array.from({ length: 11 }, (_, i) => i + '@example.com').join(',')]) {
    expect(() => invitedAddresses(value)).toThrow()
  }
})

it('checks invitation membership at enrollment, sign-in and session restoration', async () => {
  const allowed = invitedAddresses('one@example.com, two@example.com')
  const enrollment = vi.fn(async () => {})
  const principal = { userId: 'a'.repeat(24), authVersion: 1 }
  let email = 'other@example.com'
  const user = () => ({ email, emailVerified: true as const })
  const services = restrictPilot({
    enrollment, accounts: {
      login: async () => ({ user: user(), principal }),
      current: async () => user(),
      revokeAll: async () => false,
    },
  }, allowed)
  await services.enrollment('register', email)
  expect(enrollment).not.toHaveBeenCalled()
  expect(await services.accounts.login(email, 'fixture')).toBeNull()
  expect(await services.accounts.current(principal)).toBeNull()
  email = 'two@example.com'
  await services.enrollment('resend', email)
  expect(enrollment).toHaveBeenCalledWith('resend', email)
  expect(await services.accounts.current(principal)).toEqual(user())
  expect(await services.accounts.login(email, 'fixture')).toEqual({ user: user(), principal })
})
