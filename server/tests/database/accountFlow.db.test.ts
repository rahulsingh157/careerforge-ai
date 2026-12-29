import request from 'supertest'
import { createApp } from '../../src/app.js'
import { parseAuthConfig } from '../../src/config/auth.js'
import { createMongoSessionStore } from '../../src/modules/auth/session.js'
import { createAccountService } from '../../src/modules/auth/account.js'
import { createDevelopmentEnrollment } from '../../src/modules/auth/verificationMail.js'
import { createAuthTokenIndexes } from '../../src/modules/auth/emailVerification.js'
import { randomUUID } from 'node:crypto'
import mongoose, { type Connection } from 'mongoose'
import { MongoMemoryReplSet } from 'mongodb-memory-server-core'
import { expect, it } from 'vitest'
import { User, type UserSchemaFields } from '../../src/modules/users/user.model.js'
import { createActivationHandler } from '../../src/modules/auth/activation.js'
import { PasswordBlocklist } from '../../src/modules/auth/password.blocklist.js'
import {
  TEST_DATABASE_MONGO_VERSION, withTestDatabaseBinaryConfiguration,
} from './testDatabaseBinary.js'

it('registers, verifies, signs in, rotates CSRF and revokes MongoDB sessions', async () => {
  const name = 'careerforge_test_' + randomUUID().replaceAll('-', '')
  const replica = new MongoMemoryReplSet({
    binary: { version: TEST_DATABASE_MONGO_VERSION, checkMD5: true },
    replSet: { count: 1, ip: '127.0.0.1', storageEngine: 'wiredTiger', name: 'cfAccountFlow' },
  })
  let connection: Connection | undefined
  try {
    await withTestDatabaseBinaryConfiguration(false, () => replica.start())
    const uri = replica.getUri(name)
    const prefix = /^mongodb:\/\/127\.0\.0\.1:([0-9]+)\//u.exec(uri)
    if (!prefix || uri.split('?')[0] !== prefix[0] + name) {
      throw new Error('Unexpected replica set address')
    }
    connection = mongoose.createConnection(prefix[0] + name, {
      replicaSet: 'cfAccountFlow', directConnection: true,
      autoCreate: false, autoIndex: false, serverSelectionTimeoutMS: 10_000,
    })
    await connection.asPromise()
    const db = connection.db
    if (!db) throw new Error('Disposable database unavailable')
    await connection.createCollection('flow_users')
    const users = connection.model<UserSchemaFields>('FlowUser', User.schema, 'flow_users')
    await users.createIndexes()
    await createAuthTokenIndexes(db)
    const email = 'Owner@example.com'
    const password = 'Synthetic passphrase for local tests!'
    const list = new PasswordBlocklist(['synthetic blocked password'])
    const origin = 'http://localhost:5173'
    const messages: string[] = []
    const failures: string[] = []
    const enrollment = await createDevelopmentEnrollment(users, 'development', origin, {
      CAREERFORGE_DEV_EMAIL: 'resend', CAREERFORGE_DEV_RECIPIENT: email,
      RESEND_API_KEY: 're_synthetic_test_only',
    }, () => failures.push('failed'), async (_url, init) => {
      if (typeof init.body !== 'string') throw new Error('Missing mail')
      messages.push(init.body)
      return Response.json({ id: 'fixture' })
    })
    const authConfig = parseAuthConfig({
      NODE_ENV: 'test', SESSION_SECRET: '0123456789abcdef'.repeat(4),
    })
    const app = createApp({
      authConfig, corsOrigin: origin, enrollment,
      sessionStore: createMongoSessionStore(authConfig, connection),
      activation: createActivationHandler(users, list, email),
      accounts: await createAccountService(users, email, list),
    })
    const user = { email, emailVerified: true }
    async function browser() {
      const agent = request.agent(app)
      const start = await agent.get('/api/auth/csrf').set('Origin', origin).expect(200)
      const initial: unknown = start.body.data.csrfToken
      if (typeof initial !== 'string') throw new Error('Missing CSRF')
      let csrf = initial
      const post = (path: string) => agent.post('/api/auth/' + path)
        .set('Origin', origin).set('X-CSRF-Token', csrf)
      const me = () => agent.get('/api/auth/me').set('Origin', origin)
      const login = async () => {
        const response = await post('login').send({ email, password }).expect(200)
        const next: unknown = response.body.data.csrfToken
        if (typeof next !== 'string') throw new Error('Missing rotated token')
        expect(next).not.toBe(csrf)
        expect(response.headers['set-cookie']).toBeDefined()
        expect(response.headers['set-cookie']).not.toEqual(start.headers['set-cookie'])
        expect(response.body).toEqual({ success: true, data: { user, csrfToken: next } })
        csrf = next
        const restored = await me().expect(200)
        expect(restored.headers['cache-control']).toBe('no-store')
        expect(restored.body).toEqual({ success: true, data: { user } })
      }
      return { post, me, login, initial }
    }

    const a = await browser()
    await a.me().expect(401)
    await a.post('login').send({ email: { $ne: null }, password }).expect(400)
    await a.post('login').set('Origin', 'https://other.invalid').send({ email, password }).expect(403)
    const missing = await a.post('login').send({ email: 'other@example.com', password }).expect(401)
    await a.post('register').send({ email }).expect(202)
    const pending = await a.post('login').send({ email, password }).expect(401)
    expect(pending.body).toEqual(missing.body)
    expect(messages).toHaveLength(1)
    const token = /#token=([a-f0-9]{64})/u.exec(messages[0] ?? '')?.[1]
    if (!token) throw new Error('Missing test verification link')
    await a.post('verify-email').send({ token, password }).expect(200)
    await a.post('verify-email').send({ token, password }).expect(400)
    await a.me().expect(401)
    const wrong = await a.post('login').send({ email, password: 'wrong' }).expect(401)
    expect(wrong.body).toEqual(missing.body)
    await a.login()
    await a.post('logout').set('X-CSRF-Token', a.initial).expect(403)
    const b = await browser()
    await b.login()
    await a.post('logout').expect(204)
    await a.me().expect(401)
    await b.me().expect(200)
    const c = await browser()
    await c.login()
    await b.post('logout-all').expect(204)
    await b.me().expect(401)
    await c.me().expect(401)
    const account = await users.findOne({ emailNormalized: email }).select('+passwordHash').orFail()
    expect(account.authVersion).toBe(2)
    const d = await browser()
    await d.login()
    account.status = 'disabled'
    await account.save()
    await d.me().expect(401)
    const e = await browser()
    const disabled = await e.post('login').send({ email, password }).expect(401)
    expect(disabled.body).toEqual(missing.body)
    expect(failures).toEqual([])
  } finally {
    try {
      await connection?.destroy()
    } finally {
      await replica.stop()
    }
    expect(mongoose.connection.readyState).toBe(0)
  }
}, 90_000)
