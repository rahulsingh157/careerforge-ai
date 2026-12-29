import type { Model } from 'mongoose'
import type { UserSchemaFields } from '../users/user.model.js'
import { consumeVerification, findVerificationOwner, verificationDigest } from './emailVerification.js'
import { PasswordBlockedError, type PasswordBlocklist } from './password.blocklist.js'
import { PasswordPolicyError } from './password.policy.js'
import { hashNewPassword } from './password.js'

export type ActivationHandler = (
  token: string, password: string,
) => Promise<'activated' | 'invalid' | 'password' | 'busy'>

class InvalidVerification extends Error {}

export function createActivationHandler(
  users: Model<UserSchemaFields>,
  blocklist: PasswordBlocklist,
  allowedRecipient: string,
): ActivationHandler {
  const db = users.db.db
  if (!db || !allowedRecipient) throw new Error('Activation unavailable')
  const inFlight = new Set<string>()
  return async (token, password) => {
    const digest = verificationDigest(token)
    if (!digest) return 'invalid'
    // Bound concurrent work in this process and coalesce contention per link.
    if (inFlight.has(digest) || inFlight.size >= 2) return 'busy'
    inFlight.add(digest)
    try {
      const userId = await findVerificationOwner(db, token)
      if (!userId) return 'invalid'
      const filter = {
        _id: userId, status: 'pending' as const, authVersion: 0,
        emailNormalized: allowedRecipient, passwordHash: { $exists: false },
        emailVerifiedAt: null, passwordChangedAt: null,
      }
      const collation = { locale: 'simple' } as const
      if (!await users.findOne(filter).collation(collation).select('_id').lean().exec()) {
        return 'invalid'
      }
      // Keep hashing outside the retriable transaction.
      const hash = await hashNewPassword(password, blocklist)
      const session = await users.db.startSession()
      try {
        await session.withTransaction(async () => {
          if (!await consumeVerification(db, session, userId, token)) {
            throw new InvalidVerification()
          }
          const user = await users.findOne(filter).collation(collation)
            .select('+passwordHash').session(session).exec()
          if (!user) throw new InvalidVerification()
          const now = new Date()
          user.status = 'active'
          user.passwordHash = hash
          user.emailVerifiedAt = now
          user.passwordChangedAt = now
          user.authVersion = 1
          await user.save({ session })
        }, { writeConcern: { w: 'majority' }, readPreference: 'primary' })
      } finally {
        await session.endSession()
      }
      return 'activated'
    } catch (error) {
      if (error instanceof InvalidVerification) return 'invalid'
      if (error instanceof PasswordPolicyError || error instanceof PasswordBlockedError) {
        return 'password'
      }
      throw new Error('Activation unavailable')
    } finally {
      inFlight.delete(digest)
    }
  }
}
