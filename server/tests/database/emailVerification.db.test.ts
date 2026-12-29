import { ObjectId } from 'mongodb'
import { expect, it } from 'vitest'
import {
  consumeVerification,
  createAuthTokenIndexes,
  findVerificationOwner,
  issueVerification,
  replaceVerification,
} from '../../src/modules/auth/emailVerification.js'
import { createDatabaseTestResource } from './databaseTestHelper.js'

it('stores only digests, rotates links and enforces expiry before TTL cleanup', async () => {
  const resource = await createDatabaseTestResource()
  try {
    const db = resource.connection.db
    if (!db) throw new Error('Disposable database unavailable')
    await createAuthTokenIndexes(db)
    const collection = db.collection('auth_tokens')
    const indexes = await collection.indexes()
    expect(indexes).toEqual(expect.arrayContaining([
      expect.objectContaining({ key: { userId: 1, purpose: 1 }, unique: true }),
      expect.objectContaining({ key: { tokenHash: 1 }, unique: true }),
      expect.objectContaining({ key: { expiresAt: 1 }, expireAfterSeconds: 0 }),
    ]))

    const userId = new ObjectId()
    const first = issueVerification(userId)
    await replaceVerification(db, first.record)
    const stored = await collection.findOne({ userId })
    expect(stored?.['tokenHash']).toBe(first.record.tokenHash)
    expect(JSON.stringify(stored)).not.toContain(first.token)
    expect(await findVerificationOwner(db, first.token)).toEqual(userId)

    const next = issueVerification(userId)
    await replaceVerification(db, next.record)
    expect(await collection.countDocuments({ userId })).toBe(1)
    expect(await findVerificationOwner(db, first.token)).toBeNull()
    const deadline = next.record.expiresAt
    expect(await findVerificationOwner(db, next.token, new Date(deadline.getTime() - 1)))
      .toEqual(userId)
    expect(await findVerificationOwner(db, next.token, deadline)).toBeNull()
    expect(await collection.countDocuments({ userId })).toBe(1)

    const session = resource.connection.getClient().startSession()
    try {
      await expect(consumeVerification(db, session, userId, next.token))
        .rejects.toThrow('requires an active transaction')
      expect(await findVerificationOwner(db, next.token)).toEqual(userId)
    } finally {
      await session.endSession()
    }
  } finally {
    const result = await resource.cleanup()
    expect(result.connectionClosed).toBe(true)
    expect(result.serverStopped).toBe(true)
  }
})
