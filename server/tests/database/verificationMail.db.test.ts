import session from 'express-session'
import request from 'supertest'
import { expect, it, vi } from 'vitest'
import { createApp } from '../../src/app.js'
import { parseAuthConfig } from '../../src/config/auth.js'
import { User, type UserSchemaFields } from '../../src/modules/users/user.model.js'
import { createDevelopmentEnrollment } from '../../src/modules/auth/verificationMail.js'
import { createAuthTokenIndexes, findVerificationOwner } from '../../src/modules/auth/emailVerification.js'
import { createDatabaseTestResource } from './databaseTestHelper.js'

it('hands a pending owner link to a fake mail transport without exposing it over HTTP', async () => {
  const resource = await createDatabaseTestResource()
  try {
    const db = resource.connection.db
    if (!db) throw new Error('Disposable database unavailable')
    const name = 'mail_test_users'
    await resource.connection.createCollection(name)
    const users = resource.connection.model<UserSchemaFields>('MailTestUser', User.schema, name)
    await users.createIndexes()
    await createAuthTokenIndexes(db)
    const messages: string[] = []
    const failure = vi.fn()
    const email = 'Owner@example.com'
    const origin = 'http://localhost:5173'
    const enrollment = await createDevelopmentEnrollment(users, 'development', origin, {
      CAREERFORGE_DEV_EMAIL: 'resend',
      CAREERFORGE_DEV_RECIPIENT: email,
      RESEND_API_KEY: 're_synthetic_test_only',
    }, failure, async (_url, init) => {
      if (typeof init.body !== 'string') throw new Error('Missing message')
      messages.push(init.body)
      return Response.json({ id: 'fixture' })
    })
    const app = createApp({
      authConfig: parseAuthConfig({
        NODE_ENV: 'test', SESSION_SECRET: '0123456789abcdef'.repeat(4),
      }),
      sessionStore: new session.MemoryStore(),
      corsOrigin: origin,
      enrollment,
    })
    const agent = request.agent(app)
    const start = await agent.get('/api/auth/csrf').set('Origin', origin).expect(200)
    const csrf: unknown = start.body.data.csrfToken
    if (typeof csrf !== 'string') throw new Error('Missing CSRF token')
    const register = (address: string) => agent.post('/api/auth/register')
      .set('Origin', origin).set('X-CSRF-Token', csrf).send({ email: address }).expect(202)
    const ignored = await register('other@example.com')
    expect(messages).toHaveLength(0)
    expect(await users.countDocuments()).toBe(0)
    const accepted = await register('Owner@EXAMPLE.COM')
    expect(accepted.body).toEqual(ignored.body)
    expect(messages).toHaveLength(1)
    const token = /#token=([a-f0-9]{64})/u.exec(messages[0] ?? '')?.[1]
    if (!token) throw new Error('Missing verification fragment')
    const user = await users.findOne({ emailNormalized: email }).orFail()
    expect(user.status).toBe('pending')
    expect(await findVerificationOwner(db, token)).toEqual(user._id)
    const record = await db.collection('auth_tokens').findOne({ userId: user._id })
    expect(JSON.stringify(record)).not.toContain(token)
    expect(accepted.text).not.toContain(token)
    expect(failure).not.toHaveBeenCalled()
  } finally {
    const result = await resource.cleanup()
    expect(result.connectionClosed && result.serverStopped).toBe(true)
  }
})
