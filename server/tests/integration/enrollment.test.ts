import session from 'express-session'
import request from 'supertest'
import { expect, it, vi } from 'vitest'
import { createApp } from '../../src/app.js'
import { parseAuthConfig } from '../../src/config/auth.js'
import type { EnrollmentHandler } from '../../src/modules/auth/enrollment.js'

const origin = 'http://localhost:5173'
const path = '/api/auth/register'

async function setup(enrollment?: EnrollmentHandler) {
  const app = createApp({
    authConfig: parseAuthConfig({
      NODE_ENV: 'test', SESSION_SECRET: '0123456789abcdef'.repeat(4),
    }),
    sessionStore: new session.MemoryStore(),
    corsOrigin: origin,
    ...(enrollment ? { enrollment } : {}),
  })
  const agent = request.agent(app)
  const start = await agent.get('/api/auth/csrf').set('Origin', origin).expect(200)
  const token: unknown = start.body.data.csrfToken
  if (typeof token !== 'string') throw new Error('Missing CSRF token')
  const post = (url: string) => agent.post(url).set('Origin', origin)
    .set('X-CSRF-Token', token)
  return { agent, post }
}

it('accepts only an email and returns the same response for register and resend', async () => {
  const enroll = vi.fn<EnrollmentHandler>().mockResolvedValue(undefined)
  const { post } = await setup(enroll)
  const payload = { email: '  Owner@EXAMPLE.COM ' }
  const first = await post(path).send(payload).expect(202)
  const second = await post('/api/auth/verify-email/resend').send(payload).expect(202)
  expect(first.headers['cache-control']).toBe('no-store')
  expect(first.body).toEqual(second.body)
  expect(enroll.mock.calls).toEqual([
    ['register', 'Owner@example.com'], ['resend', 'Owner@example.com'],
  ])
  expect(JSON.stringify(first.body)).not.toContain('Owner')
  await post('/api/auth/verify-email/resend').send(payload).expect(429)
  expect(enroll).toHaveBeenCalledTimes(2)
})

it('rejects untrusted origins, missing tokens, extra fields and invalid email input', async () => {
  const enroll = vi.fn<EnrollmentHandler>().mockResolvedValue(undefined)
  const { agent, post } = await setup(enroll)
  const data = { email: 'user@example.com' }
  await agent.post(path).set('Origin', origin).send(data).expect(403)
  await post(path).set('Origin', 'https://other.invalid').send(data).expect(403)
  await post(path).send({ ...data, password: 'unexpected' }).expect(400)
  await post(path).send({ email: { $ne: null } }).expect(400)
  await post(path).send({ email: 'invalid' }).expect(400)
  expect(enroll).not.toHaveBeenCalled()
})

it('fails safely when enrollment is unavailable', async () => {
  const absent = await setup()
  const failed = await setup(async () => { throw new Error('synthetic-sensitive-value') })
  for (const { post } of [absent, failed]) {
    const response = await post(path).send({ email: 'user@example.com' }).expect(503)
    expect(response.body.error.code).toBe('ENROLLMENT_UNAVAILABLE')
    expect(JSON.stringify(response.body)).not.toContain('synthetic-sensitive-value')
    expect(response.headers['cache-control']).toBe('no-store')
  }
})
