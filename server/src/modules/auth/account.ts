import { multiUser } from './accountMode.js'
import type { createReports } from './reports.js'
import { randomBytes } from 'node:crypto'
import { Types, type Model } from 'mongoose'
import type { UserSchemaFields } from '../users/user.model.js'
import { toUserSelfResponse } from '../users/user.mapper.js'
import { normalizeEmail, EmailNormalizationError } from '../users/user.normalization.js'
import type { PasswordBlocklist } from './password.blocklist.js'
import { PasswordPolicyError } from './password.policy.js'
import { hashNewPassword, verifyPassword, StoredPasswordHashError } from './password.js'
import type { AuthenticatedSessionPrincipal } from './session.js'

const binary = { locale: 'simple' } as const

export async function createAccountService(
  users: Model<UserSchemaFields>, recipient: string | typeof multiUser, list: PasswordBlocklist,
) {
  if (recipient !== multiUser && (!recipient || normalizeEmail(recipient) !== recipient)) {
    throw new Error('Invalid account configuration')
  }
  const dummy = await hashNewPassword(randomBytes(32).toString('hex'), list)
  let running = 0
  let attempts: number[] = []

  function identity(principal: AuthenticatedSessionPrincipal) {
    return {
      _id: new Types.ObjectId(principal.userId), status: 'active' as const,
      ...(recipient === multiUser ? {} : { emailNormalized: recipient }),
      authVersion: principal.authVersion, emailVerifiedAt: { $ne: null },
    }
  }

  async function current(principal: AuthenticatedSessionPrincipal) {
    const row = await users.findOne(identity(principal)).collation(binary)
      .select('emailNormalized emailVerifiedAt').lean().exec()
    if (!row || !(row.emailVerifiedAt instanceof Date)) return null
    return toUserSelfResponse(row)
  }

  async function login(rawEmail: string, password: string) {
    let email: string
    try {
      email = normalizeEmail(rawEmail)
    } catch (error) {
      if (error instanceof EmailNormalizationError) return null
      throw error
    }
    // Shared process budget applies to unknown and known addresses alike.
    const now = Date.now()
    attempts = attempts.filter((at) => at > now - 60_000)
    if (running >= 2 || attempts.length >= 20) return 'busy' as const
    attempts.push(now)
    running++
    try {
      const row = await users.findOne({ emailNormalized: email }).collation(binary)
        .select('+passwordHash').lean().exec()
      const eligible = row && (recipient === multiUser || email === recipient) && row.status === 'active' &&
        row.emailVerifiedAt instanceof Date && typeof row.passwordHash === 'string' &&
        Number.isSafeInteger(row.authVersion) && row.authVersion >= 0
      const candidate = eligible && row ? row.passwordHash : dummy
      let matches: boolean
      try {
        matches = await verifyPassword(password, candidate)
      } catch (error) {
        if (error instanceof PasswordPolicyError) return null
        if (error instanceof StoredPasswordHashError) {
          await verifyPassword(password, dummy)
          return null
        }
        throw error
      }
      if (!matches || !eligible || !row) return null
      const principal = { userId: row._id.toString(), authVersion: row.authVersion }
      const user = await current(principal)
      return user ? { principal, user } : null
    } finally {
      running--
    }
  }

  async function revokeAll(principal: AuthenticatedSessionPrincipal) {
    if (principal.authVersion >= Number.MAX_SAFE_INTEGER) throw new Error('Revocation unavailable')
    const result = await users.updateOne(identity(principal),
      { $inc: { authVersion: 1 } }, { collation: binary })
    return result.modifiedCount === 1
  }

  return { login, current, revokeAll }
}

export type AccountService = Awaited<ReturnType<typeof createAccountService>> & {
  reports?: ReturnType<typeof createReports>
}
