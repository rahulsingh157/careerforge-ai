import { randomUUID } from 'node:crypto'
import { MongoServerError, type IndexDescription } from 'mongodb'
import mongoose, { type Model } from 'mongoose'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import {
  User,
  type UserSchemaFields,
} from '../../src/modules/users/user.model.js'
import { normalizeEmail } from '../../src/modules/users/user.normalization.js'
import {
  createDatabaseTestResource,
  type DatabaseTestResource,
} from './databaseTestHelper.js'

const collectionName = 'user_identity_integration'
const simpleCollation = { locale: 'simple' } as const

let resource: DatabaseTestResource | undefined
let testUserModel: Model<UserSchemaFields> | undefined

function getTestUserModel(): Model<UserSchemaFields> {
  if (testUserModel === undefined) {
    throw new Error('Dedicated test User model was not initialized')
  }
  return testUserModel
}

function getDatabase() {
  const database = resource?.connection.db
  if (database === undefined) {
    throw new Error('Dedicated test database is not connected')
  }
  return database
}

function syntheticEmail(localPart = 'user'): string {
  return normalizeEmail(`${localPart}+${randomUUID()}@example.com`)
}

async function savePendingUser(rawEmail: string) {
  const user = new (getTestUserModel())({
    emailNormalized: normalizeEmail(rawEmail),
  })
  await user.save()
  return user
}

async function captureRejection(operation: Promise<unknown>): Promise<unknown> {
  try {
    await operation
  } catch (error) {
    return error
  }
  throw new Error('Expected the database operation to reject')
}

function isDuplicateEmailIndexError(error: unknown): boolean {
  if (!(error instanceof MongoServerError) || error.code !== 11000) {
    return false
  }

  const keyPattern: unknown = error.keyPattern
  if (typeof keyPattern !== 'object' || keyPattern === null) {
    return false
  }

  const entries = Object.entries(keyPattern)
  const entry = entries[0]
  if (entries.length !== 1 || entry === undefined) {
    return false
  }

  const [field, rawDirection] = entry
  const direction: unknown = rawDirection
  return field === 'emailNormalized' && direction === 1
}

function isSimpleCollationOrDefault(collation: unknown): boolean {
  if (collation === undefined) {
    return true
  }
  if (typeof collation !== 'object' || collation === null) {
    return false
  }
  return Reflect.get(collation, 'locale') === 'simple'
}

beforeAll(async () => {
  resource = await createDatabaseTestResource()

  await resource.connection.createCollection(collectionName)
  testUserModel = resource.connection.model<UserSchemaFields>(
    'UserIdentityIntegrationUser',
    User.schema,
    collectionName,
  )
  await testUserModel.createIndexes()
})

beforeEach(async () => {
  if (testUserModel !== undefined) {
    await testUserModel.deleteMany({})
  }
})

afterAll(async () => {
  if (resource !== undefined) {
    const cleanupResult = await resource.cleanup()
    expect(cleanupResult.connectionClosed).toBe(true)
    expect(cleanupResult.serverStopped).toBe(true)
    expect(await resource.cleanup()).toEqual(cleanupResult)
  }
  expect(mongoose.connection.readyState).toBe(0)
}, 30_000)

describe('real MongoDB User identity indexes', () => {
  it('creates the declared email index and retains MongoDB binary defaults', async () => {
    const database = getDatabase()
    const indexes: IndexDescription[] = await database
      .collection(collectionName)
      .listIndexes()
      .toArray()

    const idIndex = indexes.find((index) => index.name === '_id_')
    expect(idIndex).toBeDefined()
    expect(idIndex?.key).toEqual({ _id: 1 })

    const applicationIndexes = indexes.filter((index) => index.name !== '_id_')
    expect(applicationIndexes).toHaveLength(1)

    const emailIndex = applicationIndexes[0]
    if (emailIndex === undefined) {
      throw new Error('MongoDB email identity index was not created')
    }

    expect(emailIndex.name).toBe('uniq_users_email_normalized')
    expect(emailIndex.key).toEqual({ emailNormalized: 1 })
    expect(emailIndex.unique).toBe(true)
    expect(emailIndex.sparse).not.toBe(true)
    expect(emailIndex.partialFilterExpression).toBeUndefined()
    expect(emailIndex.expireAfterSeconds).toBeUndefined()
    expect(isSimpleCollationOrDefault(emailIndex.collation)).toBe(true)
    expect(indexes.filter((index) => index.expireAfterSeconds !== undefined))
      .toHaveLength(0)

    const collectionInfo = await database
      .listCollections({ name: collectionName }, { nameOnly: false })
      .next()
    expect(collectionInfo).not.toBeNull()
    if (collectionInfo === null) {
      throw new Error('MongoDB test collection metadata was not found')
    }

    const defaultCollation: unknown = collectionInfo.options?.['collation']
    expect(isSimpleCollationOrDefault(defaultCollation)).toBe(true)
  })

  it('persists and retrieves a valid pending account without a stored credential', async () => {
    const email = syntheticEmail()
    const user = await savePendingUser(email)

    expect(user._id).toBeInstanceOf(mongoose.Types.ObjectId)

    const retrieved = await getTestUserModel().findById(user._id).exec()
    expect(retrieved).not.toBeNull()
    if (retrieved === null) {
      throw new Error('Persisted pending User was not found')
    }

    expect(retrieved.emailNormalized).toBe(email)
    expect(retrieved.status).toBe('pending')
    expect(retrieved.authVersion).toBe(0)
    expect(retrieved.emailVerifiedAt).toBeNull()
    expect(retrieved.passwordChangedAt).toBeNull()
    expect(retrieved.passwordHash).toBeUndefined()

    const stored = await getDatabase()
      .collection<Record<string, unknown>>(collectionName)
      .findOne({ _id: user._id })
    expect(stored).not.toBeNull()
    if (stored === null) {
      throw new Error('Raw pending User document was not found')
    }
    expect(Object.hasOwn(stored, 'passwordHash')).toBe(false)
  })

  it('rejects a second canonical email with MongoDB duplicate-key code 11000', async () => {
    const email = syntheticEmail()
    const first = new (getTestUserModel())({ emailNormalized: email })
    const second = new (getTestUserModel())({ emailNormalized: email })

    expect(first._id.toString()).not.toBe(second._id.toString())
    await first.save()

    const rejection = await captureRejection(second.save())
    expect(isDuplicateEmailIndexError(rejection)).toBe(true)
    await expect(
      getTestUserModel()
        .countDocuments({ emailNormalized: email })
        .collation(simpleCollation)
        .exec(),
    ).resolves.toBe(1)
  })

  it('allows two documents to validate before the unique index rejects the second insert', async () => {
    const email = syntheticEmail()
    const first = new (getTestUserModel())({ emailNormalized: email })
    const second = new (getTestUserModel())({ emailNormalized: email })

    await expect(Promise.all([first.validate(), second.validate()]))
      .resolves.toHaveLength(2)

    await first.save()
    const rejection = await captureRejection(second.save())
    expect(isDuplicateEmailIndexError(rejection)).toBe(true)
    await expect(
      getTestUserModel().countDocuments({ emailNormalized: email }).exec(),
    ).resolves.toBe(1)
  })

  it('permits exactly one of five concurrent inserts for the same identity', async () => {
    const email = syntheticEmail()
    const users = Array.from(
      { length: 5 },
      () => new (getTestUserModel())({ emailNormalized: email }),
    )

    const results = await Promise.allSettled(
      users.map((user) => user.save()),
    )
    const fulfilled = results.filter((result) => result.status === 'fulfilled')
    const rejected = results.filter(
      (result): result is PromiseRejectedResult => result.status === 'rejected',
    )

    expect(fulfilled).toHaveLength(1)
    expect(rejected).toHaveLength(4)
    for (const result of rejected) {
      expect(isDuplicateEmailIndexError(result.reason)).toBe(true)
    }
    await expect(
      getTestUserModel().countDocuments({ emailNormalized: email }).exec(),
    ).resolves.toBe(1)
  })

  it.each([
    ['domain case', 'user@EXAMPLE.COM', 'user@example.com'],
    ['IDN and punycode domains', 'user@bücher.de', 'user@xn--bcher-kva.de'],
    ['surrounding whitespace', ' user@example.com ', 'user@example.com'],
  ])('normalizes %s to one conflicting identity', async (_label, firstRaw, secondRaw) => {
    const canonicalFirstEmail = normalizeEmail(firstRaw)
    const canonicalSecondEmail = normalizeEmail(secondRaw)
    expect(canonicalFirstEmail).toBe(canonicalSecondEmail)

    await savePendingUser(firstRaw)
    const rejection = await captureRejection(savePendingUser(secondRaw))
    expect(isDuplicateEmailIndexError(rejection)).toBe(true)
    await expect(
      getTestUserModel()
        .countDocuments({ emailNormalized: canonicalFirstEmail })
        .collation(simpleCollation)
        .exec(),
    ).resolves.toBe(1)
  })

  it('keeps local-part case, plus tags, and dotted forms distinct under simple comparison', async () => {
    const addresses = [
      'Rahul@example.com',
      'rahul@example.com',
      'user@example.com',
      'user+jobs@example.com',
      'user.name@example.com',
      'username@example.com',
    ].map(normalizeEmail)

    expect(new Set(addresses).size).toBe(addresses.length)
    await Promise.all(addresses.map((email) => savePendingUser(email)))

    for (const email of addresses) {
      const found = await getTestUserModel()
        .findOne({ emailNormalized: email })
        .collation(simpleCollation)
        .exec()
      expect(found?.emailNormalized).toBe(email)
      await expect(
        getTestUserModel()
          .countDocuments({ emailNormalized: email })
          .collation(simpleCollation)
          .exec(),
      ).resolves.toBe(1)
    }
    await expect(
      getTestUserModel()
        .countDocuments({ emailNormalized: { $in: addresses } })
        .collation(simpleCollation)
        .exec(),
    ).resolves.toBe(addresses.length)
  })
})
