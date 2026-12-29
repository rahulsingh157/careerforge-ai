import request from 'supertest'
import { createApp } from '../../src/app.js'
import { parseAuthConfig } from '../../src/config/auth.js'
import { createMongoSessionStore } from '../../src/modules/auth/session.js'
import { createMultiUserServices } from '../../src/modules/auth/multiUser.js'
import { createAuthTokenIndexes } from '../../src/modules/auth/emailVerification.js'
import { randomUUID } from 'node:crypto'
import mongoose, { type Connection } from 'mongoose'
import { MongoMemoryReplSet } from 'mongodb-memory-server-core'
import { expect, it } from 'vitest'
import { User, type UserSchemaFields } from '../../src/modules/users/user.model.js'
import { PasswordBlocklist } from '../../src/modules/auth/password.blocklist.js'
import {
  TEST_DATABASE_MONGO_VERSION, withTestDatabaseBinaryConfiguration,
} from './testDatabaseBinary.js'

it('isolates two verified accounts, their reports and session revocation', async () => {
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
    const origin = 'https://careerforge-rahul.netlify.app'
    const inbox = new Map<string, string>()
    let failures = 0
    const services = await createMultiUserServices(
      users, new PasswordBlocklist(['synthetic blocked password']), origin,
      { BREVO_API_KEY: 'synthetic-fixture-only', BREVO_SENDER_EMAIL: 'sender@example.com' },
      () => { failures++ },
      async (url, init) => {
        if (url !== 'https://api.brevo.com/v3/smtp/email' || typeof init.body !== 'string') {
          throw Error('Unexpected mail request')
        }
        const mail = JSON.parse(init.body) as { to: { email: string }[]; textContent: string }
        const token = /#token=([a-f0-9]{64})/u.exec(mail.textContent)?.[1]
        if (!token || mail.to.length !== 1 || !mail.to[0]) throw Error('Bad test mail')
        inbox.set(mail.to[0].email, token)
        return Response.json({ messageId: 'fixture' }, { status: 201 })
      },
    )
    const authConfig = parseAuthConfig({
      NODE_ENV: 'test', SESSION_SECRET: '0123456789abcdef'.repeat(4),
    })
    const app = createApp({
      authConfig, corsOrigin: origin, ...services,
      sessionStore: createMongoSessionStore(authConfig, connection),
    })
    async function browser(email: string, password: string) {
      const agent = request.agent(app)
      const start = await agent.get('/api/auth/csrf').set('Origin', origin).expect(200)
      let csrf = String(start.body.data.csrfToken)
      const post = (path: string) => agent.post('/api/auth/' + path)
        .set('Origin', origin).set('X-CSRF-Token', csrf)
      const get = (path: string) => agent.get('/api/auth/' + path).set('Origin', origin)
      const registered = await post('register').send({ email }).expect(202)
      const token = inbox.get(email)
      if (!token) throw Error('Missing simulated verification')
      expect(registered.text).not.toContain(token)
      await post('verify-email').send({ token, password }).expect(200)
      await post('verify-email').send({ token, password }).expect(400)
      const signedIn = await post('login').send({ email, password }).expect(200)
      csrf = String(signedIn.body.data.csrfToken)
      expect(signedIn.body.data.user.email).toBe(email)
      return { get, post, agent, csrf }
    }
    const first = await browser('first@example.com', 'Synthetic one passphrase!')
    const second = await browser('second@example.com', 'Synthetic two passphrase!')
    expect(inbox.size).toBe(2)
    expect(failures).toBe(0)
    await first.post('reports').send({ kind: 'plan', text: 'First private plan' }).expect(201)
    const reports = await first.get('reports').expect(200)
    expect(reports.body.data).toHaveLength(1)
    const id = String(reports.body.data[0].id)
    expect((await second.get('reports').expect(200)).body.data).toEqual([])
    await second.agent.delete('/api/auth/reports/' + id).set('Origin', origin)
      .set('X-CSRF-Token', second.csrf).expect(404)
    expect((await first.get('reports').expect(200)).body.data).toHaveLength(1)
    await first.post('logout-all').expect(204)
    await first.get('me').expect(401)
    expect((await second.get('me').expect(200)).body.data.user.email).toBe('second@example.com')
    await services.enrollment('register', 'pending@example.com')
    const stale = inbox.get('pending@example.com')
    if (!stale) throw Error('Missing address-change fixture')
    await db.collection('flow_users').updateOne({ emailNormalized: 'pending@example.com' },
      { $set: { emailNormalized: 'changed@example.com' } })
    expect(await services.activation(stale, 'Synthetic passphrase three!')).toBe('invalid')
  } finally {
    try {
      await connection?.destroy()
    } finally {
      await replica.stop()
    }
  }
}, 90_000)
