import { randomUUID } from 'node:crypto'
import mongoose, { type Model } from 'mongoose'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  User,
  type UserDocument,
  type UserSchemaFields,
} from '../../src/modules/users/user.model.js'
import { normalizeEmail } from '../../src/modules/users/user.normalization.js'
import {
  toUserSelfResponse,
  UserSelfResponseError,
} from '../../src/modules/users/user.mapper.js'
import {
  createDatabaseTestResource,
  type DatabaseTestResource,
} from './databaseTestHelper.js'

const collectionName = 'user_persistence_integration'
const VERIFIED_AT = new Date('2026-03-05T10:15:30.000Z')
const PASSWORD_CHANGED_AT = new Date('2026-03-06T11:20:30.000Z')
const ACTIVE_PASSWORD_HASH = 'synthetic-active-password-hash-sentinel'
const DISABLED_PASSWORD_HASH = 'synthetic-disabled-password-hash-sentinel'
const MAPPER_PASSWORD_HASH = 'synthetic-mapper-password-hash-sentinel'
const SERIALIZATION_AUTH_VERSION = 91

let resource: DatabaseTestResource | undefined
let testUserModel: Model<UserSchemaFields> | undefined

function getTestUserModel(): Model<UserSchemaFields> {
  if (testUserModel === undefined) {
    throw new Error('Dedicated test User model was not initialized')
  }
  return testUserModel
}

function makeEmail(localPart: string): string {
  return normalizeEmail(`${localPart}+${randomUUID()}@example.com`)
}

function makePendingUser(emailNormalized = makeEmail('pending')): UserDocument {
  const TestUser = getTestUserModel()
  return new TestUser({ emailNormalized })
}

function makeActiveUser(
  emailNormalized = makeEmail('active'),
  passwordHash = ACTIVE_PASSWORD_HASH,
): UserDocument {
  const TestUser = getTestUserModel()
  return new TestUser({
    emailNormalized,
    passwordHash,
    emailVerifiedAt: VERIFIED_AT,
    status: 'active',
    authVersion: 4,
    passwordChangedAt: PASSWORD_CHANGED_AT,
  })
}

function makeDisabledUser(
  emailNormalized = makeEmail('disabled'),
): UserDocument {
  const TestUser = getTestUserModel()
  return new TestUser({
    emailNormalized,
    passwordHash: DISABLED_PASSWORD_HASH,
    emailVerifiedAt: VERIFIED_AT,
    status: 'disabled',
    authVersion: 7,
    passwordChangedAt: PASSWORD_CHANGED_AT,
  })
}

function expectExactSelfResponse(
  input: Parameters<typeof toUserSelfResponse>[0],
  email: string,
): void {
  const response = toUserSelfResponse(input)
  expect(response).toEqual({ email, emailVerified: true })
  expect(Object.keys(response).sort()).toEqual(['email', 'emailVerified'])
}

beforeAll(async () => {
  resource = await createDatabaseTestResource()

  await resource.connection.createCollection(collectionName)
  testUserModel = resource.connection.model<UserSchemaFields>(
    'UserPersistenceIntegrationUser',
    User.schema,
    collectionName,
  )
  await testUserModel.createIndexes()
})

afterAll(async () => {
  if (resource !== undefined) {
    const cleanupResult = await resource.cleanup()
    expect(cleanupResult.connectionClosed).toBe(true)
    expect(cleanupResult.serverStopped).toBe(true)
  }
  expect(mongoose.connection.readyState).toBe(0)
}, 30_000)

describe('real MongoDB User persistence and credential projection', () => {
  it('persists valid pending, active, and disabled account state', async () => {
    const pending = makePendingUser()
    const active = makeActiveUser()
    const disabled = makeDisabledUser()

    await Promise.all([pending.save(), active.save(), disabled.save()])

    const persistedActive = await getTestUserModel()
      .findById(active._id)
      .select('+passwordHash')
      .exec()
    const persistedDisabled = await getTestUserModel()
      .findById(disabled._id)
      .select('+passwordHash')
      .exec()
    const persistedPending = await getTestUserModel()
      .findById(pending._id)
      .exec()

    expect(persistedPending?.status).toBe('pending')
    expect(persistedPending?.passwordHash).toBeUndefined()
    expect(persistedPending?.emailVerifiedAt).toBeNull()
    expect(persistedPending?.passwordChangedAt).toBeNull()
    expect(persistedPending?.authVersion).toBe(0)

    expect(persistedActive?.status).toBe('active')
    expect(persistedActive?.emailNormalized).toBe(active.emailNormalized)
    expect(persistedActive?.passwordHash).toBe(ACTIVE_PASSWORD_HASH)
    expect(persistedActive?.emailVerifiedAt).toEqual(VERIFIED_AT)
    expect(persistedActive?.passwordChangedAt).toEqual(PASSWORD_CHANGED_AT)
    expect(persistedActive?.authVersion).toBe(4)
    expect(persistedActive?.createdAt).toBeInstanceOf(Date)
    expect(persistedActive?.updatedAt).toBeInstanceOf(Date)

    expect(persistedDisabled?.status).toBe('disabled')
    expect(persistedDisabled?.emailNormalized).toBe(disabled.emailNormalized)
    expect(persistedDisabled?.passwordHash).toBe(DISABLED_PASSWORD_HASH)
    expect(persistedDisabled?.emailVerifiedAt).toEqual(VERIFIED_AT)
    expect(persistedDisabled?.passwordChangedAt).toEqual(PASSWORD_CHANGED_AT)
    expect(persistedDisabled?.authVersion).toBe(7)
    expect(persistedDisabled?.createdAt).toBeInstanceOf(Date)
    expect(persistedDisabled?.updatedAt).toBeInstanceOf(Date)
  })

  it('excludes passwordHash from default findOne and findById queries', async () => {
    const user = makeActiveUser()
    await user.save()

    const byId = await getTestUserModel().findById(user._id).exec()
    const byEmail = await getTestUserModel()
      .findOne({ emailNormalized: user.emailNormalized })
      .exec()

    expect(byId?.isSelected('passwordHash')).toBe(false)
    expect(byId?.passwordHash).toBeUndefined()
    expect(byEmail?.isSelected('passwordHash')).toBe(false)
    expect(byEmail?.passwordHash).toBeUndefined()
  })

  it('retrieves passwordHash only when explicitly selected', async () => {
    const user = makeActiveUser()
    await user.save()

    const byId = await getTestUserModel()
      .findById(user._id)
      .select('+passwordHash')
      .exec()
    const byEmail = await getTestUserModel()
      .findOne({ emailNormalized: user.emailNormalized })
      .select('+passwordHash')
      .exec()

    expect(byId?.isSelected('passwordHash')).toBe(true)
    expect(byId?.passwordHash).toBe(ACTIVE_PASSWORD_HASH)
    expect(byEmail?.isSelected('passwordHash')).toBe(true)
    expect(byEmail?.passwordHash).toBe(ACTIVE_PASSWORD_HASH)
  })

  it('excludes passwordHash from default lean results and includes explicit selection', async () => {
    const user = makeActiveUser()
    await user.save()

    const defaultLean = await getTestUserModel()
      .findById(user._id)
      .lean()
      .exec()
    const selectedLean = await getTestUserModel()
      .findById(user._id)
      .select('+passwordHash')
      .lean()
      .exec()

    if (defaultLean === null || defaultLean === undefined) {
      throw new Error('Default lean User was not found')
    }
    expect(defaultLean.passwordHash).toBeUndefined()
    expect(Object.hasOwn(defaultLean, 'passwordHash')).toBe(false)
    expect(selectedLean?.passwordHash).toBe(ACTIVE_PASSWORD_HASH)
  })

  it('shows stored credentials in unprojected aggregation results', async () => {
    const user = makeActiveUser()
    await user.save()

    const results = await getTestUserModel()
      .aggregate<Record<string, unknown>>([
        { $match: { _id: user._id } },
      ])
      .exec()
    const result = results[0]
    expect(result).toBeDefined()
    if (result === undefined) {
      throw new Error('Aggregation did not return the persisted User')
    }

    expect(result['passwordHash']).toBe(ACTIVE_PASSWORD_HASH)
    expect(result['authVersion']).toBe(4)
    expect(result['passwordChangedAt']).toEqual(PASSWORD_CHANGED_AT)
  })

  it('excludes sensitive fields with an explicit safe aggregation projection', async () => {
    const user = makeActiveUser()
    await user.save()

    const results = await getTestUserModel()
      .aggregate<Record<string, unknown>>([
        { $match: { _id: user._id } },
        {
          $project: {
            _id: 0,
            emailNormalized: 1,
            emailVerifiedAt: 1,
          },
        },
      ])
      .exec()
    const result = results[0]
    expect(result).toBeDefined()
    if (result === undefined) {
      throw new Error('Safe aggregation projection returned no User')
    }

    expect(Object.keys(result).sort()).toEqual([
      'emailNormalized',
      'emailVerifiedAt',
    ])
    expect(result['passwordHash']).toBeUndefined()
    expect(result['authVersion']).toBeUndefined()
    expect(result['passwordChangedAt']).toBeUndefined()
  })

  it('maps hydrated, lean, and aggregation results with credentials to the safe response', async () => {
    const email = makeEmail('mapper')
    const user = makeActiveUser(email, MAPPER_PASSWORD_HASH)
    await user.save()

    const hydrated = await getTestUserModel()
      .findById(user._id)
      .select('+passwordHash')
      .exec()
    const lean = await getTestUserModel()
      .findById(user._id)
      .select('+passwordHash')
      .lean()
      .exec()
    const aggregated = await getTestUserModel()
      .aggregate<Record<string, unknown>>([
        { $match: { _id: user._id } },
      ])
      .exec()
    const aggregateInput = aggregated[0]

    expect(hydrated).not.toBeNull()
    expect(lean).not.toBeNull()
    expect(aggregateInput).toBeDefined()
    if (hydrated === null || lean === null || aggregateInput === undefined) {
      throw new Error('Credential-bearing User query result was missing')
    }

    expect(hydrated.passwordHash).toBe(MAPPER_PASSWORD_HASH)
    expect(lean.passwordHash).toBe(MAPPER_PASSWORD_HASH)
    expect(aggregateInput['passwordHash']).toBe(MAPPER_PASSWORD_HASH)

    expectExactSelfResponse(hydrated, email)
    expectExactSelfResponse(lean, email)
    expectExactSelfResponse(aggregateInput, email)
  })

  it('removes sensitive fields from serialization without mutating a selected document', async () => {
    const user = makeActiveUser(
      makeEmail('serialization'),
      MAPPER_PASSWORD_HASH,
    )
    user.authVersion = SERIALIZATION_AUTH_VERSION
    await user.save()

    const credentialBearing = await getTestUserModel()
      .findById(user._id)
      .select('+passwordHash')
      .exec()
    expect(credentialBearing).not.toBeNull()
    if (credentialBearing === null) {
      throw new Error('Credential-bearing User document was not found')
    }

    const originalPasswordHash = credentialBearing.passwordHash
    const originalAuthVersion = credentialBearing.authVersion
    const originalPasswordChangedAt = credentialBearing.passwordChangedAt
    const originalVersion = credentialBearing.__v
    const jsonObject = credentialBearing.toJSON()
    const plainObject = credentialBearing.toObject()
    const jsonString = JSON.stringify(credentialBearing)

    for (const serialized of [jsonObject, plainObject]) {
      expect(Object.hasOwn(serialized, 'passwordHash')).toBe(false)
      expect(Object.hasOwn(serialized, 'authVersion')).toBe(false)
      expect(Object.hasOwn(serialized, 'passwordChangedAt')).toBe(false)
      expect(Object.hasOwn(serialized, '__v')).toBe(false)
      expect(serialized.emailNormalized).toBe(user.emailNormalized)
    }
    expect(jsonString).not.toContain(MAPPER_PASSWORD_HASH)
    expect(jsonString).not.toContain(PASSWORD_CHANGED_AT.toISOString())
    expect(jsonString).not.toContain(`"authVersion":${SERIALIZATION_AUTH_VERSION}`)
    expect(jsonString).not.toContain(`"__v":${String(originalVersion)}`)

    expect(credentialBearing.passwordHash).toBe(originalPasswordHash)
    expect(credentialBearing.authVersion).toBe(originalAuthVersion)
    expect(credentialBearing.passwordChangedAt).toBe(originalPasswordChangedAt)
    expect(credentialBearing.__v).toBe(originalVersion)
  })

  it('maps an explicitly safe aggregation projection', async () => {
    const email = makeEmail('safe-aggregate')
    const user = makeActiveUser(email, MAPPER_PASSWORD_HASH)
    await user.save()

    const results = await getTestUserModel()
      .aggregate<Record<string, unknown>>([
        { $match: { _id: user._id } },
        {
          $project: {
            _id: 0,
            emailNormalized: 1,
            emailVerifiedAt: 1,
          },
        },
      ])
      .exec()
    const result = results[0]
    expect(result).toBeDefined()
    if (result === undefined) {
      throw new Error('Safe aggregation projection returned no User')
    }

    expectExactSelfResponse(result, email)
    expect(result['passwordHash']).toBeUndefined()
  })

  it('rejects aggregation results missing required mapper projection fields', async () => {
    const user = makeActiveUser()
    await user.save()

    const missingEmail = await getTestUserModel()
      .aggregate<Record<string, unknown>>([
        { $match: { _id: user._id } },
        { $project: { _id: 0, emailVerifiedAt: 1 } },
      ])
      .exec()
    const missingVerificationTimestamp = await getTestUserModel()
      .aggregate<Record<string, unknown>>([
        { $match: { _id: user._id } },
        { $project: { _id: 0, emailNormalized: 1 } },
      ])
      .exec()

    const missingEmailResult = missingEmail[0]
    const missingTimestampResult = missingVerificationTimestamp[0]
    expect(missingEmailResult).toBeDefined()
    expect(missingTimestampResult).toBeDefined()
    if (
      missingEmailResult === undefined ||
      missingTimestampResult === undefined
    ) {
      throw new Error('Required-field projection fixture was not returned')
    }

    expect(() => toUserSelfResponse(missingEmailResult))
      .toThrow(UserSelfResponseError)
    expect(() => toUserSelfResponse(missingTimestampResult))
      .toThrow(UserSelfResponseError)
  })

  it('keeps the application default Mongoose connection disconnected', () => {
    expect(mongoose.connection.readyState).toBe(0)
  })
})
