import * as argon2 from 'argon2'
import { normalizePasswordInput } from './password.policy.js'
import type { PasswordBlocklist } from './password.blocklist.js'
import { screenNewPassword } from './password.blocklist.js'

const CURRENT_PROFILE = {
  id: 'development',
  memoryCost: 65_536,
  timeCost: 3,
  parallelism: 4,
} as const

const REHASH_TEST_PROFILE = {
  id: 'lower-cost-compatible',
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
} as const

const SUPPORTED_PROFILES = [CURRENT_PROFILE, REHASH_TEST_PROFILE] as const
const ARGON2_VERSION = 19
const PASSWORD_HASH_LENGTH = 32
const PASSWORD_SALT_LENGTH = 16
const MAX_STORED_HASH_LENGTH = 256

const CURRENT_HASH_OPTIONS = {
  type: argon2.argon2id,
  memoryCost: CURRENT_PROFILE.memoryCost,
  timeCost: CURRENT_PROFILE.timeCost,
  parallelism: CURRENT_PROFILE.parallelism,
  hashLength: PASSWORD_HASH_LENGTH,
  version: ARGON2_VERSION,
} satisfies argon2.HashOptions

const ENCODED_ARGON2ID_PATTERN =
  /^\$argon2id\$v=(\d+)\$m=(\d+),t=(\d+),p=(\d+)\$([A-Za-z0-9+/]+)\$([A-Za-z0-9+/]+)$/u

type SupportedProfile = typeof SUPPORTED_PROFILES[number]

type ParsedPasswordHash = Readonly<{
  encodedHash: string
  profile: SupportedProfile
}>

export class StoredPasswordHashError extends Error {
  readonly code = 'INVALID_STORED_PASSWORD_HASH'

  constructor() {
    super('Stored password hash is invalid')
    this.name = 'StoredPasswordHashError'
  }
}

export class PasswordHashOperationError extends Error {
  readonly code = 'PASSWORD_HASH_OPERATION_FAILED'

  constructor() {
    super('Password hashing operation failed')
    this.name = 'PasswordHashOperationError'
  }
}

function parseCanonicalInteger(value: string): number | undefined {
  const parsedValue = Number(value)
  if (!Number.isSafeInteger(parsedValue) || String(parsedValue) !== value) {
    return undefined
  }

  return parsedValue
}

function hasExpectedBase64Length(value: string, expectedLength: number): boolean {
  const decodedValue = Buffer.from(value, 'base64')
  const canonicalValue = decodedValue.toString('base64').replace(/=+$/u, '')

  return decodedValue.length === expectedLength && canonicalValue === value
}

function parseStoredPasswordHash(input: unknown): ParsedPasswordHash {
  if (
    typeof input !== 'string' ||
    input.length === 0 ||
    input.length > MAX_STORED_HASH_LENGTH
  ) {
    throw new StoredPasswordHashError()
  }

  const match = ENCODED_ARGON2ID_PATTERN.exec(input)
  if (!match) {
    throw new StoredPasswordHashError()
  }

  const rawVersion = match[1]
  const rawMemoryCost = match[2]
  const rawTimeCost = match[3]
  const rawParallelism = match[4]
  const salt = match[5]
  const digest = match[6]

  if (
    rawVersion === undefined ||
    rawMemoryCost === undefined ||
    rawTimeCost === undefined ||
    rawParallelism === undefined ||
    salt === undefined ||
    digest === undefined
  ) {
    throw new StoredPasswordHashError()
  }

  const version = parseCanonicalInteger(rawVersion)
  const memoryCost = parseCanonicalInteger(rawMemoryCost)
  const timeCost = parseCanonicalInteger(rawTimeCost)
  const parallelism = parseCanonicalInteger(rawParallelism)

  if (
    version !== ARGON2_VERSION ||
    memoryCost === undefined ||
    timeCost === undefined ||
    parallelism === undefined ||
    !hasExpectedBase64Length(salt, PASSWORD_SALT_LENGTH) ||
    !hasExpectedBase64Length(digest, PASSWORD_HASH_LENGTH)
  ) {
    throw new StoredPasswordHashError()
  }

  const profile = SUPPORTED_PROFILES.find((supportedProfile) =>
    supportedProfile.memoryCost === memoryCost &&
    supportedProfile.timeCost === timeCost &&
    supportedProfile.parallelism === parallelism
  )

  if (!profile) {
    throw new StoredPasswordHashError()
  }

  return { encodedHash: input, profile }
}

export async function hashNewPassword(
  input: unknown,
  blocklist: PasswordBlocklist | null | undefined,
): Promise<string> {
  const normalizedPassword = screenNewPassword(input, blocklist)

  try {
    const encodedHash = await argon2.hash(normalizedPassword, CURRENT_HASH_OPTIONS)
    const parsedHash = parseStoredPasswordHash(encodedHash)
    if (parsedHash.profile.id !== CURRENT_PROFILE.id) {
      throw new PasswordHashOperationError()
    }

    return encodedHash
  } catch {
    throw new PasswordHashOperationError()
  }
}

export async function verifyPassword(
  input: unknown,
  storedHash: unknown,
): Promise<boolean> {
  const normalizedPassword = normalizePasswordInput(input)
  const parsedHash = parseStoredPasswordHash(storedHash)

  try {
    return await argon2.verify(parsedHash.encodedHash, normalizedPassword)
  } catch {
    throw new PasswordHashOperationError()
  }
}

export function needsPasswordRehash(storedHash: unknown): boolean {
  const { profile } = parseStoredPasswordHash(storedHash)
  return profile.id !== CURRENT_PROFILE.id
}
