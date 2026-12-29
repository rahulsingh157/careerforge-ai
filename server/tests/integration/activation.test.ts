import session from 'express-session'
import request from 'supertest'
import { expect, it, vi } from 'vitest'
import { createApp } from '../../src/app.js'
import { parseAuthConfig } from '../../src/config/auth.js'
import type { ActivationHandler } from '../../src/modules/auth/activation.js'

const origin = 'http://localhost:5173'
const path = '/api/auth/verify-email'
const payload = { token: 'ab'.repeat(32), password: 'synthetic input for testing' }

async function setup(activation?: ActivationHandler) {
  const agent = request.agent(createApp({
    authConfig: parseAuthConfig({
      NODE_ENV: 'test', SESSION_SECRET: '0123456789abcdef'.repeat(4),
    }),
    sessionStore: new session.MemoryStore(), corsOrigin: origin,
    ...(activation ? { activation } : {}),
  }))
  const start = await agent.get('/api/auth/csrf').set('Origin', origin).expect(200)
  const csrf: unknown = start.body.data.csrfToken
  if (typeof csrf !== 'string') throw new Error('Missing CSRF token')
  const post = () => agent.post(path).set('Origin', origin).set('X-CSRF-Token', csrf)
  return { agent, post }
}

it('requires CSRF, origin and exact token/password fields before activation', async () => {
  const activate = vi.fn<ActivationHandler>().mockResolvedValue('activated')
  const { agent, post } = await setup(activate)
  await agent.post(path).set('Origin', origin).send(payload).expect(403)
  await post().set('Origin', 'https://other.invalid').send(payload).expect(403)
  await post().send({ ...payload, status: 'active' }).expect(400)
  await post().send({ ...payload, token: 'x'.repeat(64) }).expect(400)
  await post().send({ ...payload, password: { $ne: null } }).expect(400)
  expect(activate).not.toHaveBeenCalled()
  const result = await post().send(payload).expect(200)
  expect(activate).toHaveBeenCalledWith(payload.token, payload.password)
  expect(result.headers['cache-control']).toBe('no-store')
  expect(result.body).toEqual({ success: true, data: { message: 'Email verified. Please sign in.' } })
})

it('maps rejection, capacity and provider failures without returning secrets', async () => {
  const activate = vi.fn<ActivationHandler>()
    .mockResolvedValueOnce('invalid')
    .mockResolvedValueOnce('password')
    .mockResolvedValueOnce('busy')
    .mockRejectedValueOnce(new Error(payload.token + payload.password))
  const { post } = await setup(activate)
  for (const status of [400, 400, 429, 503]) {
    const result = await post().send(payload).expect(status)
    expect(result.headers['cache-control']).toBe('no-store')
    expect(result.text).not.toContain(payload.token)
    expect(result.text).not.toContain(payload.password)
  }
  const disabled = await setup()
  await disabled.post().send(payload).expect(503)
})

it('bounds repeated attempts from the same client', async () => {
  const activate = vi.fn<ActivationHandler>().mockResolvedValue('invalid')
  const { post } = await setup(activate)
  for (let i = 0; i < 10; i++) await post().send(payload).expect(400)
  await post().send(payload).expect(429)
  expect(activate).toHaveBeenCalledTimes(10)
})
