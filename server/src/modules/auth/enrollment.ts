import { multiUser } from './accountMode.js'
import { MongoServerError } from 'mongodb'
import type { Model } from 'mongoose'
import type { UserSchemaFields } from '../users/user.model.js'
import { normalizeEmail } from '../users/user.normalization.js'
import { issueVerification, type EmailVerificationRecord } from './emailVerification.js'

export type EnrollmentAction = 'register' | 'resend'
export type EnrollmentHandler = (
  action: EnrollmentAction, email: string,
) => Promise<void>

// An adapter should accept the notification quickly, without logging its contents.
export type VerificationDelivery = (email: string, token: string) => Promise<void>

const cooldownMs = 60_000
const binary = { locale: 'simple' } as const

function duplicateOn(error: unknown, fields: string[]): boolean {
  if (!(error instanceof MongoServerError) || error.code !== 11000) return false
  const pattern: unknown = error.keyPattern
  return typeof pattern === 'object' && pattern !== null &&
    Object.keys(pattern).length === fields.length &&
    fields.every((key) => Object.hasOwn(pattern, key))
}

// Construct once after database connection and explicit index provisioning.
export async function createEnrollmentHandler(
  users: Model<UserSchemaFields>,
  deliver: VerificationDelivery,
  onDeliveryFailure: () => void,
  mode?: typeof multiUser,
): Promise<EnrollmentHandler> {
  const db = users.db.db
  if (!db) throw new Error('Enrollment database unavailable')
  const tokens = db.collection<EmailVerificationRecord>('auth_tokens')
  const [identityIndexes, tokenIndexes] = await Promise.all([
    db.collection(users.collection.name).indexes(),
    tokens.indexes(),
  ])
  function hasUnique(indexes: typeof tokenIndexes, fields: string[]) {
    return indexes.some((index) =>
      index.unique === true && !index.sparse && !index.partialFilterExpression &&
      (!index.collation || index.collation.locale === 'simple') &&
      Object.keys(index.key).length === fields.length &&
      fields.every((field, i) => Object.keys(index.key)[i] === field &&
        Reflect.get(index.key, field) === 1))
  }
  if (!hasUnique(identityIndexes, ['emailNormalized']) ||
      !hasUnique(tokenIndexes, ['userId', 'purpose']) ||
      !hasUnique(tokenIndexes, ['tokenHash'])) {
    throw new Error('Enrollment indexes unavailable')
  }

  return async (action, email) => {
    const emailNormalized = normalizeEmail(email)
    const lookup = () => users.findOne({ emailNormalized })
      .collation(binary).select('_id status').exec()
    let user = await lookup()
    if (!user && action === 'register') {
      try {
        user = await new users({ emailNormalized }).save()
      } catch (error) {
        if (!duplicateOn(error, ['emailNormalized'])) throw error
        user = await lookup()
      }
    }
    if (!user || user.status !== 'pending') return

    const { token, record } = issueVerification(user._id)
    // Atomic claim. The unique user/purpose key suppresses simultaneous
    // sends. A second register never rotates a still-valid link.
    const eligibility = action === 'register'
      ? { expiresAt: { $lte: record.createdAt } }
      : { createdAt: { $lte: new Date(record.createdAt.getTime() - cooldownMs) } }
    try {
      await tokens.replaceOne(
        { userId: record.userId, purpose: record.purpose, ...eligibility },
        mode === multiUser ? { ...record, emailNormalized } : record,
        { upsert: true, collation: binary },
      )
    } catch (error) {
      if (duplicateOn(error, ['userId', 'purpose'])) return
      throw error
    }
    try {
      await deliver(emailNormalized, token)
    } catch {
      // Keep the cooldown. The client can request a fresh link after it.
      // An account-specific delivery failure must not disclose membership.
      onDeliveryFailure()
    }
  }
}
