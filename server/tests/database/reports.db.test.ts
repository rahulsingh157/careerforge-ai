import session from 'express-session'
import request from 'supertest'
import { expect, it } from 'vitest'
import { createApp } from '../../src/app.js'
import { parseAuthConfig } from '../../src/config/auth.js'
import { createReports } from '../../src/modules/auth/reports.js'
import { createDatabaseTestResource } from './databaseTestHelper.js'

const origin = 'http://localhost:5173'
const path = '/api/auth/reports'

it('isolates reports, checks the current session and enforces an atomic limit', async () => {
  const resource = await createDatabaseTestResource()
  try {
    const db = resource.connection.db
    if (!db) throw Error('Test database unavailable')
    const reports = createReports(db)
    const user = { email: 'Owner@example.com', emailVerified: true }
    const owner = 'a'.repeat(24)
    const other = 'b'.repeat(24)
    let active = true
    const agent = request.agent(createApp({
      authConfig: parseAuthConfig({ NODE_ENV: 'test', SESSION_SECRET: '0123456789abcdef'.repeat(4) }),
      sessionStore: new session.MemoryStore(), corsOrigin: origin,
      accounts: {
        reports,
        login: async () => ({ user, principal: { userId: owner, authVersion: 1 } }),
        current: async () => active ? user : null,
        revokeAll: async () => false,
      },
    }))
    await agent.get(path).expect(401)
    const start = await agent.get('/api/auth/csrf').set('Origin', origin).expect(200)
    const login = await agent.post('/api/auth/login').set('Origin', origin)
      .set('X-CSRF-Token', String(start.body.data.csrfToken))
      .send({ email: user.email, password: 'fixture' }).expect(200)
    const token = String(login.body.data.csrfToken)
    const send = () => agent.post(path).set('Origin', origin).set('X-CSRF-Token', token)
    const input = { kind: 'plan', text: 'Synthetic plan' } as const
    await agent.post(path).set('Origin', origin).send(input).expect(403)
    await send().send({ ...input, owner: other }).expect(400)
    await send().send({ ...input, text: 'x'.repeat(20_001) }).expect(400)
    await send().send(input).expect(201)
    await reports.save(other, { kind: 'review', text: 'Private review' })
    const list = await agent.get(path).expect('Cache-Control', /no-store/).expect(200)
    expect(list.body.data).toEqual([{ ...input, id: expect.any(String), createdAt: expect.any(String) }])
    const id = String(list.body.data[0].id)
    const foreign = (await reports.list(other))[0]
    if (!foreign) throw Error('Fixture missing')
    const remove = (key: string) => agent.delete(path + '/' + key).set('Origin', origin)
    await remove(id).expect(403)
    await remove(foreign.id).set('X-CSRF-Token', token).expect(404)
    expect(await reports.list(other)).toHaveLength(1)
    await remove(id).set('X-CSRF-Token', token).expect(204)
    expect(await reports.list(owner)).toHaveLength(0)
    const results = await Promise.all(Array.from({ length: 22 }, () => reports.save(owner, input)))
    expect(results.filter(Boolean)).toHaveLength(20)
    await send().send(input).expect(409)
    active = false
    await agent.get(path).expect(401)
    await send().send(input).expect(401)
  } finally {
    const result = await resource.cleanup()
    expect(result.connectionClosed && result.serverStopped).toBe(true)
  }
}, 20_000)
