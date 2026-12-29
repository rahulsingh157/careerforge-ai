import {
  EmailNormalizationError,
  normalizeEmail,
} from './user.normalization.js'

export type UserSelfResponse = Readonly<{
  email: string
  emailVerified: boolean
}>

export type UserSelfInput = Readonly<{
  emailNormalized?: unknown
  emailVerifiedAt?: unknown
}>

export class UserSelfResponseError extends Error {
  readonly code = 'INVALID_USER_SELF_RESPONSE'

  constructor() {
    super('User self response data is invalid')
    this.name = 'UserSelfResponseError'
  }
}

function isCanonicalEmail(value: unknown): value is string {
  if (typeof value !== 'string') {
    return false
  }

  try {
    return normalizeEmail(value) === value
  } catch (error) {
    if (error instanceof EmailNormalizationError) {
      return false
    }

    throw error
  }
}

function isValidTimestamp(value: unknown): value is Date {
  return value instanceof Date && Number.isFinite(value.getTime())
}

export function toUserSelfResponse(input: UserSelfInput): UserSelfResponse {
  if (typeof input !== 'object' || input === null) {
    throw new UserSelfResponseError()
  }

  const email = input.emailNormalized
  const emailVerifiedAt = input.emailVerifiedAt

  if (
    !isCanonicalEmail(email) ||
    (emailVerifiedAt !== null && !isValidTimestamp(emailVerifiedAt))
  ) {
    throw new UserSelfResponseError()
  }

  return {
    email,
    emailVerified: emailVerifiedAt !== null,
  }
}
