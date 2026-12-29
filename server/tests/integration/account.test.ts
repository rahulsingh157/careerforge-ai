import session from 'express-session'
import request from 'supertest'
import { expect, it, vi } from 'vitest'
import { createApp } from '../../src/app.js'
import { parseAuthConfig } from '../../src/config/auth.js'
import type { AccountService } from '../../src/modules/auth/account.js'

const origin = 'http://localhost:5173'
const credentials = { email: 'Owner@example.com', password: 'synthetic account fixture' }

async function setup() {
  const store = new session.MemoryStore()
  const login = vi.fn<AccountService['login']>()
  const agent = request.agent(createApp({
    authConfig: parseAuthConfig({
      NODE_ENV: 'test', SESSION_SECRET: '0123456789abcdef'.repeat(4),
    }),
    corsOrigin: origin, sessionStore: store,
    accounts: { login, current: async () => null, revokeAll: async () => false },
  }))
  const start = await agent.get('/api/auth/csrf').set('Origin', origin).expect(200)
  const csrf: unknown = start.body.data.csrfToken
  if (typeof csrf !== 'string') throw new Error('Missing CSRF')
  const submit = () => agent.post('/api/auth/login').set('Origin', origin)
    .set('X-CSRF-Token', csrf).send(credentials)
  return { store, login, agent, submit }
}

it('does not issue a session cookie when sign-in persistence fails', async () => {
  const { store, login, submit } = await setup()
  login.mockResolvedValue({
    user: { email: credentials.email, emailVerified: true },
    principal: { userId: 'a'.repeat(24), authVersion: 1 },
  })
  const save = vi.spyOn(store, 'set').mockImplementation((_id, _data, done) => {
    done?.(new Error('synthetic-store-failure'))
  })
  try {
    const result = await submit().expect(503)
    expect(result.headers['set-cookie']).toBeUndefined()
    expect(result.text).not.toContain('synthetic-store-failure')
    expect(save).toHaveBeenCalledOnce()
  } finally {
    save.mockRestore()
  }
})

it('rejects missing CSRF and returns safe failures for busy or unavailable sign-in', async () => {
  const { login, agent, submit } = await setup()
  await agent.post('/api/auth/login').set('Origin', origin).send(credentials).expect(403)
  expect(login).not.toHaveBeenCalled()
  login.mockResolvedValueOnce('busy').mockRejectedValueOnce(new Error(credentials.password))
  await submit().expect(429)
  const response = await submit().expect(503)
  expect(response.text).not.toContain(credentials.password)
  expect(response.headers['cache-control']).toBe('no-store')
})
