import { randomUUID } from 'node:crypto'
import mongoose, { type Connection } from 'mongoose'
import { MongoMemoryReplSet } from 'mongodb-memory-server-core'
import { expect, it } from 'vitest'
import { User, type UserSchemaFields } from '../../src/modules/users/user.model.js'
import { createActivationHandler } from '../../src/modules/auth/activation.js'
import { PasswordBlocklist } from '../../src/modules/auth/password.blocklist.js'
import { verifyPassword } from '../../src/modules/auth/password.js'
import {
  createAuthTokenIndexes, findVerificationOwner, issueVerification, replaceVerification,
} from '../../src/modules/auth/emailVerification.js'
import {
  TEST_DATABASE_MONGO_VERSION, withTestDatabaseBinaryConfiguration,
} from './testDatabaseBinary.js'

it('rolls back a failed save and lets exactly one competing activation commit', async () => {
  const name = 'careerforge_test_' + randomUUID().replaceAll('-', '')
  const replica = new MongoMemoryReplSet({
    binary: { version: TEST_DATABASE_MONGO_VERSION, checkMD5: true },
    replSet: { count: 1, ip: '127.0.0.1', storageEngine: 'wiredTiger', name: 'cfActivation' },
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
      replicaSet: 'cfActivation', directConnection: true,
      autoCreate: false, autoIndex: false, serverSelectionTimeoutMS: 10_000,
    })
    await connection.asPromise()
    const db = connection.db
    if (!db) throw new Error('Disposable database unavailable')
    const schema = User.schema.clone()
    let simulateFailure = false
    schema.pre('save', function () {
      if (simulateFailure) throw new Error('synthetic save failure')
    })
    await connection.createCollection('activation_users')
    const users = connection.model<UserSchemaFields>('ActivationUser', schema, 'activation_users')
    await users.createIndexes()
    await createAuthTokenIndexes(db)
    const email = 'Owner@example.com'
    const account = await new users({ emailNormalized: email }).save()
    const blocked = 'synthetic blocked password'
    const list = new PasswordBlocklist([blocked])
    const activate = createActivationHandler(users, list, email)
    const otherWorker = createActivationHandler(users, list, email)
    const first = 'synthetic credential one'
    const second = 'synthetic credential two'
    const expired = issueVerification(account._id, new Date(Date.now() - 86_401_000))
    await replaceVerification(db, expired.record)
    expect(await activate(expired.token, first)).toBe('invalid')
    const { token, record } = issueVerification(account._id)
    await replaceVerification(db, record)
    expect(await activate(token, blocked)).toBe('password')
    expect(await activate(token, 'short')).toBe('password')
    expect(await createActivationHandler(users, list, 'other@example.com')(token, first))
      .toBe('invalid')
    simulateFailure = true
    await expect(activate(token, first)).rejects.toThrow('Activation unavailable')
    simulateFailure = false
    expect(await findVerificationOwner(db, token)).toEqual(account._id)
    const pending = await users.findById(account._id).select('+passwordHash').orFail()
    expect(pending.status).toBe('pending')
    expect(pending.passwordHash).toBeUndefined()
    const results = await Promise.all([activate(token, first), otherWorker(token, second)])
    expect([...results].sort()).toEqual(['activated', 'invalid'])
    expect(await findVerificationOwner(db, token)).toBeNull()
    expect(await activate(token, first)).toBe('invalid')
    const active = await users.findById(account._id).select('+passwordHash').orFail()
    expect(active.status).toBe('active')
    expect(active.authVersion).toBe(1)
    expect(active.emailVerifiedAt).toBeInstanceOf(Date)
    expect(active.passwordChangedAt).toEqual(active.emailVerifiedAt)
    expect(await verifyPassword(results[0] === 'activated' ? first : second, active.passwordHash))
      .toBe(true)
    expect(await verifyPassword(results[0] === 'activated' ? second : first, active.passwordHash))
      .toBe(false)
    const stale = issueVerification(account._id)
    await replaceVerification(db, stale.record)
    expect(await activate(stale.token, second)).toBe('invalid')
  } finally {
    try {
      await connection?.destroy()
    } finally {
      await replica.stop()
    }
    expect(mongoose.connection.readyState).toBe(0)
  }
}, 90_000)
