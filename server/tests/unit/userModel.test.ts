import mongoose from 'mongoose'
import { describe, expect, it } from 'vitest'
import {
  User,
  type UserDocument,
  type UserSchemaFields,
} from '../../src/modules/users/user.model.js'
import { normalizeEmail } from '../../src/modules/users/user.normalization.js'

const SYNTHETIC_PASSWORD_HASH = 'synthetic-test-password-hash'
const VERIFIED_AT = new Date('2026-01-01T12:00:00.000Z')
const PASSWORD_CHANGED_AT = new Date('2026-01-02T12:00:00.000Z')
const SYNTHETIC_AUTH_VERSION = 8675309
const SYNTHETIC_VERSION_KEY = 918273645

function pendingUser(
  overrides: Partial<UserSchemaFields> = {},
): UserDocument {
  return new User({
    emailNormalized: 'user@example.com',
    ...overrides,
  })
}

function activeUser(
  overrides: Partial<UserSchemaFields> = {},
): UserDocument {
  return new User({
    emailNormalized: 'user@example.com',
    passwordHash: SYNTHETIC_PASSWORD_HASH,
    emailVerifiedAt: VERIFIED_AT,
    status: 'active',
    authVersion: 1,
    passwordChangedAt: PASSWORD_CHANGED_AT,
    ...overrides,
  })
}

function disabledUser(
  overrides: Partial<UserSchemaFields> = {},
): UserDocument {
  return new User({
    emailNormalized: 'user@example.com',
    passwordHash: SYNTHETIC_PASSWORD_HASH,
    emailVerifiedAt: VERIFIED_AT,
    status: 'disabled',
    authVersion: 2,
    passwordChangedAt: PASSWORD_CHANGED_AT,
    ...overrides,
  })
}

function sensitiveUser(): UserDocument {
  const user = activeUser({
    emailNormalized: 'Owner+private@example.com',
    authVersion: SYNTHETIC_AUTH_VERSION,
  })
  user.__v = SYNTHETIC_VERSION_KEY
  return user
}

async function expectInvalid(document: UserDocument): Promise<void> {
  await expect(document.validate()).rejects.toThrow()
}

async function expectValid(document: UserDocument): Promise<void> {
  await expect(document.validate()).resolves.toBeUndefined()
}

describe('User model', () => {
  describe('sensitive serialization', () => {
    it('keeps explicitly set credentials available to server-side code', () => {
      const user = sensitiveUser()

      expect(user.passwordHash).toBe(SYNTHETIC_PASSWORD_HASH)
    })

    it('removes sensitive fields from toJSON while preserving ordinary data', () => {
      const user = sensitiveUser()
      const serialized = user.toJSON()

      expect(serialized.emailNormalized).toBe('Owner+private@example.com')
      expect(serialized.status).toBe('active')
      expect(serialized).not.toHaveProperty('passwordHash')
      expect(serialized).not.toHaveProperty('authVersion')
      expect(serialized).not.toHaveProperty('passwordChangedAt')
      expect(serialized).not.toHaveProperty('__v')
    })

    it('removes sensitive fields from toObject while preserving ordinary data', () => {
      const user = sensitiveUser()
      const serialized = user.toObject()

      expect(serialized.emailNormalized).toBe('Owner+private@example.com')
      expect(serialized.status).toBe('active')
      expect(serialized).not.toHaveProperty('passwordHash')
      expect(serialized).not.toHaveProperty('authVersion')
      expect(serialized).not.toHaveProperty('passwordChangedAt')
      expect(serialized).not.toHaveProperty('__v')
    })

    it('excludes sensitive values from JSON.stringify output', () => {
      const user = sensitiveUser()
      const serialized = JSON.stringify(user)

      expect(serialized).toContain('"emailNormalized":"Owner+private@example.com"')
      expect(serialized).toContain('"status":"active"')
      expect(serialized).not.toContain(SYNTHETIC_PASSWORD_HASH)
      expect(serialized).not.toContain(String(SYNTHETIC_AUTH_VERSION))
      expect(serialized).not.toContain(PASSWORD_CHANGED_AT.toISOString())
      expect(serialized).not.toContain(String(SYNTHETIC_VERSION_KEY))
    })

    it('does not mutate the underlying document while serializing', () => {
      const user = sensitiveUser()
      const passwordChangedAt = user.passwordChangedAt

      user.toJSON()
      user.toObject()

      expect(user.passwordHash).toBe(SYNTHETIC_PASSWORD_HASH)
      expect(user.authVersion).toBe(SYNTHETIC_AUTH_VERSION)
      expect(user.passwordChangedAt).toBe(passwordChangedAt)
      expect(user.__v).toBe(SYNTHETIC_VERSION_KEY)
    })
  })

  describe('valid account documents', () => {
    it.each([
      ['pending', () => pendingUser()],
      ['active', () => activeUser()],
      ['disabled', () => disabledUser()],
    ])('validates a %s account', async (_status, createUser) => {
      const user = createUser()

      await expectValid(user)
    })

    it('applies pending-state defaults and allows Mongoose to create the id', () => {
      const user = pendingUser()

      expect(user._id).toBeInstanceOf(mongoose.Types.ObjectId)
      expect(user.status).toBe('pending')
      expect(user.authVersion).toBe(0)
      expect(user.passwordHash).toBeUndefined()
      expect(user.emailVerifiedAt).toBeNull()
      expect(user.passwordChangedAt).toBeNull()
    })

    it('accepts the shared canonical email without changing local-part identity', async () => {
      const email = normalizeEmail('Rahul+jobs@EXAMPLE.COM')
      const user = pendingUser({ emailNormalized: email })

      await expectValid(user)
      expect(user.emailNormalized).toBe('Rahul+jobs@example.com')
    })

    it('uses Mongoose timestamps', () => {
      expect(User.schema.options.timestamps).toBe(true)
    })
  })

  describe('email validation', () => {
    it.each([
      ['malformed address', 'not-an-email'],
      ['noncanonical domain case', 'user@EXAMPLE.COM'],
    ])('rejects a %s', async (_description, emailNormalized) => {
      const user = pendingUser({ emailNormalized })

      await expect(user.validate())
        .rejects.toThrow('Email address must be canonical')
    })
  })

  describe('status and state invariants', () => {
    it('rejects an invalid account status', async () => {
      const user = pendingUser()
      user.set('status', 'archived')

      await expect(user.validate()).rejects.toThrow('Account status is invalid')
    })

    it('rejects a pending account with a credential', async () => {
      await expectInvalid(pendingUser({
        passwordHash: SYNTHETIC_PASSWORD_HASH,
      }))
    })

    it.each([
      ['email verification timestamp', { emailVerifiedAt: VERIFIED_AT }],
      ['password change timestamp', { passwordChangedAt: PASSWORD_CHANGED_AT }],
    ])('rejects a pending account with a %s', async (_description, fields) => {
      await expectInvalid(pendingUser(fields))
    })

    it('rejects a pending account with a nonzero authVersion', async () => {
      await expectInvalid(pendingUser({ authVersion: 1 }))
    })

    it('rejects an active account without a password hash', async () => {
      const user = activeUser()
      user.passwordHash = null

      await expectInvalid(user)
    })

    it.each([
      ['emailVerifiedAt', { emailVerifiedAt: null }],
      ['passwordChangedAt', { passwordChangedAt: null }],
    ])('rejects an active account without %s', async (_description, fields) => {
      await expectInvalid(activeUser(fields))
    })

    it('rejects a disabled account without retained credentials', async () => {
      const user = disabledUser()
      user.passwordHash = null

      await expectInvalid(user)
    })

    it.each([
      ['emailVerifiedAt', { emailVerifiedAt: null }],
      ['passwordChangedAt', { passwordChangedAt: null }],
    ])('rejects a disabled account without %s', async (_description, fields) => {
      await expectInvalid(disabledUser(fields))
    })

    it('rejects invalid timestamp values', async () => {
      await expectInvalid(activeUser({
        emailVerifiedAt: new Date(Number.NaN),
      }))
    })

    it('rejects a blank password hash', async () => {
      await expect(activeUser({ passwordHash: '   ' }).validate())
        .rejects.toThrow('Password hash must be nonblank')
    })

    it.each([
      ['negative', -1],
      ['fractional', 1.5],
      ['unsafe integer', Number.MAX_SAFE_INTEGER + 1],
    ])('rejects a %s authVersion', async (_description, authVersion) => {
      await expect(activeUser({ authVersion }).validate())
        .rejects.toThrow('Authentication version must be a nonnegative safe integer')
    })
  })

  describe('password hash projection', () => {
    it('excludes passwordHash from default query selection', () => {
      expect(User.schema.path('passwordHash').options.select).toBe(false)
    })

    it('does not treat an unselected passwordHash as missing stored data', async () => {
      const user = User.hydrate({
        emailNormalized: 'user@example.com',
        emailVerifiedAt: VERIFIED_AT,
        status: 'active',
        authVersion: 1,
        passwordChangedAt: PASSWORD_CHANGED_AT,
      }, { passwordHash: 0 })

      expect(user.isSelected('passwordHash')).toBe(false)
      await expectValid(user)
    })

    it('rejects an explicitly modified blank passwordHash on a partial document', async () => {
      const user = User.hydrate({
        emailNormalized: 'user@example.com',
        emailVerifiedAt: VERIFIED_AT,
        status: 'active',
        authVersion: 1,
        passwordChangedAt: PASSWORD_CHANGED_AT,
      }, { passwordHash: 0 })
      user.passwordHash = ' '

      await expect(user.validate())
        .rejects.toThrow('Password hash must be nonblank')
    })

    it('rejects an account-state change when the credential is projected out', async () => {
      const user = User.hydrate({
        emailNormalized: 'user@example.com',
        emailVerifiedAt: VERIFIED_AT,
        status: 'active',
        authVersion: 1,
        passwordChangedAt: PASSWORD_CHANGED_AT,
      }, { passwordHash: 0 })
      user.status = 'disabled'

      await expect(user.validate())
        .rejects.toThrow('Account state cannot be validated from a partial document')
    })

    it('rejects an inconsistent fully selected hydrated document', async () => {
      const user = User.hydrate({
        emailNormalized: 'user@example.com',
        emailVerifiedAt: VERIFIED_AT,
        status: 'active',
        authVersion: 1,
        passwordChangedAt: PASSWORD_CHANGED_AT,
      }, {
        emailNormalized: 1,
        passwordHash: 1,
        emailVerifiedAt: 1,
        status: 1,
        authVersion: 1,
        passwordChangedAt: 1,
      })

      expect(user.isSelected('passwordHash')).toBe(true)
      await expectInvalid(user)
    })
  })

  describe('email identity index declaration', () => {
    it('declares one ascending unique email index with the approved options', () => {
      const emailIndexes = User.schema.indexes().filter(([keyPattern]) =>
        Object.keys(keyPattern).includes('emailNormalized')
      )

      expect(emailIndexes).toHaveLength(1)
      const declaration = emailIndexes[0]
      if (!declaration) {
        throw new Error('Expected emailNormalized index metadata')
      }

      const [keyPattern, options] = declaration
      expect(keyPattern).toEqual({ emailNormalized: 1 })
      expect(options.unique).toBe(true)
      expect(options.name).toBe('uniq_users_email_normalized')
      expect(options.collation).toEqual({ locale: 'simple' })
      expect(options.sparse).not.toBe(true)
      expect(options.partialFilterExpression).toBeUndefined()
      expect(options.expireAfterSeconds).toBeUndefined()
    })

    it('declares no additional credential, auth-version or TTL indexes', () => {
      const prohibitedFields = new Set([
        'passwordHash',
        'authVersion',
        'createdAt',
        'updatedAt',
      ])
      const prohibitedIndexes = User.schema.indexes().filter(
        ([keyPattern, options]) =>
          Object.keys(keyPattern).some((path) => prohibitedFields.has(path)) ||
          options.expireAfterSeconds !== undefined,
      )

      expect(prohibitedIndexes).toHaveLength(0)
    })
  })

  it('does not initiate a database connection when the model is imported', () => {
    expect(mongoose.connection.readyState).toBe(0)
  })
})
