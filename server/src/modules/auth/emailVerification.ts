import { createHash, randomBytes } from 'node:crypto'
import type { ClientSession, Db, ObjectId } from 'mongodb'

const LIFETIME_MS = 24 * 60 * 60 * 1_000
const PURPOSE = 'email_verification' as const

export type EmailVerificationRecord = Readonly<{
  userId: ObjectId
  purpose: typeof PURPOSE
  emailNormalized?: string
  tokenHash: string
  createdAt: Date
  expiresAt: Date
}>

export function verificationDigest(input: unknown): string | null {
  if (typeof input !== 'string' || !/^[a-f0-9]{64}$/u.test(input)) {
    return null
  }
  return createHash('sha256').update(input, 'ascii').digest('hex')
}

// The caller passes token only to the delivery adapter. Never log the result.
export function issueVerification(userId: ObjectId, now = new Date()) {
  const token = randomBytes(32).toString('hex')
  const tokenHash = verificationDigest(token)
  const expiresAt = new Date(now.getTime() + LIFETIME_MS)
  if (!tokenHash || !Number.isFinite(expiresAt.getTime())) {
    throw new Error('Could not issue email verification')
  }
  const record: EmailVerificationRecord = {
    userId,
    purpose: PURPOSE,
    tokenHash,
    createdAt: new Date(now.getTime()),
    expiresAt,
  }
  return { token, record } as const
}

function records(db: Db) {
  return db.collection<EmailVerificationRecord>('auth_tokens')
}

// Explicit provisioning only. Verify indexes before enabling enrollment.
export async function createAuthTokenIndexes(db: Db): Promise<void> {
  await records(db).createIndexes([
    { key: { userId: 1, purpose: 1 }, unique: true, name: 'uniq_auth_user_purpose' },
    { key: { tokenHash: 1 }, unique: true, name: 'uniq_auth_token_hash' },
    { key: { expiresAt: 1 }, expireAfterSeconds: 0, name: 'ttl_auth_tokens' },
  ])
}

// Only call after checking the pending account and enforcing resend limits.
// Replacing a user's record invalidates the previous link.
export async function replaceVerification(
  db: Db,
  record: EmailVerificationRecord,
  session?: ClientSession,
): Promise<void> {
  const { userId, tokenHash, createdAt, expiresAt } = record
  await records(db).replaceOne(
    { userId, purpose: PURPOSE },
    { userId, tokenHash, createdAt, expiresAt, purpose: PURPOSE,
      ...(record.emailNormalized === undefined ? {} : { emailNormalized: record.emailNormalized }) },
    { upsert: true, ...(session ? { session } : {}) },
  )
}

// Preliminary lookup only. This does not authorize activation.
export async function findVerificationOwner(
  db: Db,
  token: unknown,
  now = new Date(),
): Promise<ObjectId | null> {
  const tokenHash = verificationDigest(token)
  if (!tokenHash) return null
  const match = await records(db).findOne(
    { purpose: PURPOSE, tokenHash, expiresAt: { $gt: now } },
    { projection: { userId: 1, _id: 0 } },
  )
  return match?.userId ?? null
}

// Multi-user links must still belong to the exact address that received them.
export async function findVerificationTarget(db: Db, tokenHash: string) {
  const row = await records(db).findOne(
    { purpose: PURPOSE, tokenHash, expiresAt: { $gt: new Date() } },
    { projection: { userId: 1, emailNormalized: 1, _id: 0 } },
  )
  if (!row?.userId || typeof row.emailNormalized !== 'string' || !row.emailNormalized) return null
  return { userId: row.userId, emailNormalized: row.emailNormalized }
}

// The activation service must use the same transaction for the pending-to-active
// update and throw on a failed update so the token deletion rolls back.
export async function consumeVerification(
  db: Db,
  session: ClientSession,
  userId: ObjectId,
  token: unknown,
  emailNormalized?: string,
): Promise<boolean> {
  if (!session.inTransaction()) {
    throw new Error('Email verification requires an active transaction')
  }
  const tokenHash = verificationDigest(token)
  if (!tokenHash) return false
  const result = await records(db).deleteOne(
    { userId, purpose: PURPOSE, tokenHash, expiresAt: { $gt: new Date() },
      ...(emailNormalized === undefined ? {} : { emailNormalized }) },
    { session, collation: { locale: 'simple' } },
  )
  return result.deletedCount === 1
}
