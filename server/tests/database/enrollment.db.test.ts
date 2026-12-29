import { expect, it, vi } from 'vitest'
import { User, type UserSchemaFields } from '../../src/modules/users/user.model.js'
import { createEnrollmentHandler } from '../../src/modules/auth/enrollment.js'
import {
  createAuthTokenIndexes, findVerificationOwner,
} from '../../src/modules/auth/emailVerification.js'
import { createDatabaseTestResource } from './databaseTestHelper.js'

it('deduplicates pending registrations, limits resends and protects established users', async () => {
  const resource = await createDatabaseTestResource()
  try {
    const db = resource.connection.db
    if (!db) throw new Error('Disposable database unavailable')
    const name = 'enrollment_users'
    await resource.connection.createCollection(name)
    const users = resource.connection.model<UserSchemaFields>('EnrollmentUser', User.schema, name)
    const mail: string[] = []
    const failure = vi.fn()
    const deliver = async (_email: string, token: string) => { mail.push(token) }
    await createAuthTokenIndexes(db)
    await expect(createEnrollmentHandler(users, deliver, failure))
      .rejects.toThrow('Enrollment indexes unavailable')
    await users.createIndexes()
    const enroll = await createEnrollmentHandler(users, deliver, failure)
    const email = 'Owner@example.com'
    await enroll('resend', email)
    expect(await users.countDocuments()).toBe(0)
    await Promise.all(Array.from({ length: 5 }, () => enroll('register', email)))
    expect(await users.countDocuments()).toBe(1)
    const pending = await users.findOne({ emailNormalized: email }).select('+passwordHash').orFail()
    expect(pending.status).toBe('pending')
    expect(pending.passwordHash).toBeUndefined()
    expect(mail).toHaveLength(1)
    expect(await findVerificationOwner(db, mail[0])).toEqual(pending._id)
    await enroll('resend', email)
    expect(mail).toHaveLength(1)

    const tokens = db.collection('auth_tokens')
    await tokens.updateOne({ userId: pending._id }, {
      $set: { createdAt: new Date(Date.now() - 61_000) },
    })
    await enroll('register', email)
    expect(mail).toHaveLength(1)
    await Promise.all([enroll('resend', email), enroll('resend', email)])
    expect(mail).toHaveLength(2)
    expect(await findVerificationOwner(db, mail[0])).toBeNull()
    expect(await findVerificationOwner(db, mail[1])).toEqual(pending._id)

    for (const status of ['active', 'disabled'] as const) {
      const address = status + '@example.com'
      const existing = await new users({
        emailNormalized: address, status, authVersion: 3,
        passwordHash: 'synthetic-only', passwordChangedAt: new Date(), emailVerifiedAt: new Date(),
      }).save()
      const before = await db.collection(name).findOne({ _id: existing._id })
      await enroll('register', address)
      await enroll('resend', address)
      expect(await db.collection(name).findOne({ _id: existing._id })).toEqual(before)
      expect(await tokens.countDocuments({ userId: existing._id })).toBe(0)
    }
    expect(mail).toHaveLength(2)
    expect(failure).not.toHaveBeenCalled()
    const broken = await createEnrollmentHandler(users, async () => {
      throw new Error('synthetic-provider-error')
    }, failure)
    await broken('register', 'other@example.com')
    expect(failure.mock.calls).toEqual([[]])
  } finally {
    const result = await resource.cleanup()
    expect(result.connectionClosed && result.serverStopped).toBe(true)
  }
})
