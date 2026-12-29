import * as argon2 from 'argon2'
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import {
  PasswordBlockedError,
  PasswordBlocklist,
  PasswordScreeningUnavailableError,
} from '../../src/modules/auth/password.blocklist.js'
import { PasswordPolicyError } from '../../src/modules/auth/password.policy.js'
import {
  hashNewPassword,
  needsPasswordRehash,
  PasswordHashOperationError,
  StoredPasswordHashError,
  verifyPassword,
} from '../../src/modules/auth/password.js'

vi.mock('argon2', async (importOriginal) => {
  const actual = await importOriginal<typeof import('argon2')>()

  return {
    ...actual,
    hash: vi.fn(actual.hash),
    verify: vi.fn(actual.verify),
  }
})

const REHASH_TEST_OPTIONS = {
  type: argon2.argon2id,
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
  hashLength: 32,
  version: 19,
} satisfies argon2.HashOptions

const validPassword = '  Mixed Unicode ünicode 🧭 passphrase  '
const blocklist = new PasswordBlocklist([
  'synthetic blocked password',
  'short',
])

let currentHash: string | undefined
let secondCurrentHash: string | undefined
let legacyShortPasswordHash: string | undefined

function getCurrentHash(): string {
  if (currentHash === undefined) {
    throw new Error('Current-profile test hash was not initialized')
  }

  return currentHash
}

function getSecondCurrentHash(): string {
  if (secondCurrentHash === undefined) {
    throw new Error('Second current-profile test hash was not initialized')
  }

  return secondCurrentHash
}

function getLegacyShortPasswordHash(): string {
  if (legacyShortPasswordHash === undefined) {
    throw new Error('Legacy test hash was not initialized')
  }

  return legacyShortPasswordHash
}

beforeAll(async () => {
  currentHash = await hashNewPassword(validPassword, blocklist)
  secondCurrentHash = await hashNewPassword(validPassword, blocklist)
  legacyShortPasswordHash = await argon2.hash('short', REHASH_TEST_OPTIONS)
}, 30_000)

beforeEach(() => {
  vi.mocked(argon2.hash).mockClear()
  vi.mocked(argon2.verify).mockClear()
})

afterEach(() => {
  vi.mocked(argon2.hash).mockClear()
  vi.mocked(argon2.verify).mockClear()
})

describe('password Argon2id service', () => {
  it('hashes screened passwords with the explicit current Argon2id profile and random salts', () => {
    const firstHash = getCurrentHash()
    const secondHash = getSecondCurrentHash()
    const currentProfilePattern =
      /^\$argon2id\$v=19\$m=65536,t=3,p=4\$[A-Za-z0-9+/]+\$[A-Za-z0-9+/]+$/u

    expect(firstHash).toMatch(currentProfilePattern)
    expect(secondHash).toMatch(currentProfilePattern)
    expect(firstHash).not.toBe(secondHash)
    expect(firstHash.split('$')[4]).not.toBe(secondHash.split('$')[4])
  })

  it('verifies matching and mismatching credentials while preserving Unicode and spaces', async () => {
    const encodedHash = getCurrentHash()

    expect(await verifyPassword(validPassword, encodedHash)).toBe(true)
    expect(await verifyPassword(
      `${'  Mixed Unicode u\u0308nicode 🧭 passphrase  '}`,
      encodedHash,
    )).toBe(true)
    expect(await verifyPassword('  wrong Unicode 🧭 password  ', encodedHash))
      .toBe(false)
  })

  it('verifies a short blocklisted existing password without enrollment checks', async () => {
    expect(await verifyPassword('short', getLegacyShortPasswordHash()))
      .toBe(true)
  })

  it('detects current and supported lower-cost profiles without native verification', () => {
    expect(needsPasswordRehash(getCurrentHash())).toBe(false)
    expect(needsPasswordRehash(getLegacyShortPasswordHash())).toBe(true)
  })

  it('requires screening and strength validation before hashing', async () => {
    const nativeHash = vi.mocked(argon2.hash)
    const blockedPassword = 'SyntheticBlockedPassword14'
    const blockedList = new PasswordBlocklist([blockedPassword])

    await expect(hashNewPassword(blockedPassword, blockedList))
      .rejects.toBeInstanceOf(PasswordBlockedError)
    await expect(hashNewPassword('short', blocklist))
      .rejects.toBeInstanceOf(PasswordPolicyError)
    await expect(hashNewPassword(validPassword, undefined))
      .rejects.toBeInstanceOf(PasswordScreeningUnavailableError)

    expect(nativeHash).not.toHaveBeenCalled()
  })

  it('rejects malformed, unsupported, and oversized hashes before native verification', async () => {
    const nativeVerify = vi.mocked(argon2.verify)
    const validHash = getCurrentHash()
    const unsupportedAlgorithm = validHash.replace('$argon2id$', '$argon2i$')
    const unsupportedVersion = validHash.replace('$v=19$', '$v=16$')
    const unsupportedCosts = validHash.replace(
      'm=65536,t=3,p=4',
      'm=65535,t=3,p=4',
    )
    const invalidSaltLength = validHash.replace(
      /\$[A-Za-z0-9+/]+\$/u,
      '$AQ$',
    )
    const invalidDigestLength = validHash.replace(
      /\$[A-Za-z0-9+/]+$/u,
      '$AQ',
    )

    for (const storedHash of [
      '',
      '$argon2id$broken',
      unsupportedAlgorithm,
      unsupportedVersion,
      unsupportedCosts,
      invalidSaltLength,
      invalidDigestLength,
      'x'.repeat(257),
    ]) {
      await expect(verifyPassword(validPassword, storedHash))
        .rejects.toBeInstanceOf(StoredPasswordHashError)
    }

    expect(nativeVerify).not.toHaveBeenCalled()
  })

  it('keeps malformed stored hashes distinct from native operational failures', async () => {
    const malformedStoredValue = 'synthetic malformed stored hash'
    let malformedError: unknown
    try {
      needsPasswordRehash(malformedStoredValue)
    } catch (error) {
      malformedError = error
    }

    expect(malformedError).toBeInstanceOf(StoredPasswordHashError)
    if (!(malformedError instanceof StoredPasswordHashError)) {
      throw new Error('Expected a safe stored-hash format error')
    }

    expect(malformedError.code).toBe('INVALID_STORED_PASSWORD_HASH')
    expect(malformedError.message).toBe('Stored password hash is invalid')
    expect(String(malformedError)).not.toContain(malformedStoredValue)
    expect(JSON.stringify(malformedError)).not.toContain(malformedStoredValue)

    const nativeVerify = vi.mocked(argon2.verify).mockRejectedValueOnce(
      new Error(
        `synthetic native failure contains ${validPassword} ${getCurrentHash()}`,
      ),
    )
    const operationError = await verifyPassword(validPassword, getCurrentHash())
      .catch((error: unknown) => error)

    expect(nativeVerify).toHaveBeenCalledTimes(1)
    expect(operationError).toBeInstanceOf(PasswordHashOperationError)
    if (!(operationError instanceof PasswordHashOperationError)) {
      throw new Error('Expected a sanitized password operation error')
    }

    expect(operationError.code).toBe('PASSWORD_HASH_OPERATION_FAILED')
    expect(operationError.message).toBe('Password hashing operation failed')
    expect(String(operationError)).not.toContain(validPassword)
    expect(String(operationError)).not.toContain(getCurrentHash())
    expect(JSON.stringify(operationError)).not.toContain(validPassword)
    expect(JSON.stringify(operationError)).not.toContain(getCurrentHash())
  })

  it('sanitizes native hashing failures without exposing the password', async () => {
    const nativeHash = vi.mocked(argon2.hash).mockRejectedValueOnce(
      new Error(`synthetic hash failure contains ${validPassword}`),
    )
    const operationError = await hashNewPassword(validPassword, blocklist)
      .catch((error: unknown) => error)

    expect(nativeHash).toHaveBeenCalledTimes(1)
    expect(operationError).toBeInstanceOf(PasswordHashOperationError)
    if (!(operationError instanceof PasswordHashOperationError)) {
      throw new Error('Expected a sanitized password operation error')
    }

    expect(String(operationError)).not.toContain(validPassword)
    expect(JSON.stringify(operationError)).not.toContain(validPassword)
  })
})
