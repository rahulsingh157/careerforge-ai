import mongoose from 'mongoose'
import { describe, expect, it } from 'vitest'
import { User } from '../../src/modules/users/user.model.js'
import {
  toUserSelfResponse,
  UserSelfResponseError,
  type UserSelfInput,
} from '../../src/modules/users/user.mapper.js'

const VERIFIED_AT = new Date('2026-03-05T10:15:30.000Z')
const SYNTHETIC_HASH = 'synthetic-mapper-hash-sentinel'
const SYNTHETIC_TOKEN = 'synthetic-verification-token-sentinel'

describe('toUserSelfResponse', () => {
  it('maps canonical email and a valid verification timestamp', () => {
    expect(toUserSelfResponse({
      emailNormalized: 'user@example.com',
      emailVerifiedAt: VERIFIED_AT,
    })).toEqual({
      email: 'user@example.com',
      emailVerified: true,
    })
  })

  it('marks a null verification timestamp as unverified', () => {
    expect(toUserSelfResponse({
      emailNormalized: 'user@example.com',
      emailVerifiedAt: null,
    })).toEqual({
      email: 'user@example.com',
      emailVerified: false,
    })
  })

  it('preserves local-part case and plus-addressing', () => {
    expect(toUserSelfResponse({
      emailNormalized: 'Rahul+jobs@example.com',
      emailVerifiedAt: null,
    }).email).toBe('Rahul+jobs@example.com')
  })

  it('returns exactly the approved response keys', () => {
    const response = toUserSelfResponse({
      emailNormalized: 'user@example.com',
      emailVerifiedAt: VERIFIED_AT,
    })

    expect(Object.keys(response).sort()).toEqual(['email', 'emailVerified'])
  })

  it('accepts a hydrated Mongoose document', async () => {
    const user = new User({
      emailNormalized: 'Owner+test@example.com',
      passwordHash: SYNTHETIC_HASH,
      emailVerifiedAt: VERIFIED_AT,
      status: 'active',
      authVersion: 1,
      passwordChangedAt: VERIFIED_AT,
    })

    await user.validate()

    expect(toUserSelfResponse(user)).toEqual({
      email: 'Owner+test@example.com',
      emailVerified: true,
    })
  })

  it('accepts a plain projected object', () => {
    const projectedUser = {
      emailNormalized: 'user@example.com',
      emailVerifiedAt: null,
    }

    expect(toUserSelfResponse(projectedUser)).toEqual({
      email: 'user@example.com',
      emailVerified: false,
    })
  })

  it('omits sensitive and future fields from the response', () => {
    const projectedUser = {
      _id: new mongoose.Types.ObjectId(),
      emailNormalized: 'user@example.com',
      emailVerifiedAt: VERIFIED_AT,
      passwordHash: SYNTHETIC_HASH,
      authVersion: 47,
      passwordChangedAt: VERIFIED_AT,
      status: 'active',
      token: SYNTHETIC_TOKEN,
      futureInternalField: 'future-value-sentinel',
    }
    const response = toUserSelfResponse(projectedUser)
    const serializedResponse = JSON.stringify(response)

    expect(response).toEqual({
      email: 'user@example.com',
      emailVerified: true,
    })
    expect(serializedResponse).not.toContain(SYNTHETIC_HASH)
    expect(serializedResponse).not.toContain(SYNTHETIC_TOKEN)
    expect(serializedResponse).not.toContain('future-value-sentinel')
  })

  it.each([
    ['missing email', { emailVerifiedAt: null }],
    ['missing verification timestamp', { emailNormalized: 'user@example.com' }],
    ['undefined email', { emailNormalized: undefined, emailVerifiedAt: null }],
    ['undefined verification timestamp', {
      emailNormalized: 'user@example.com',
      emailVerifiedAt: undefined,
    }],
  ])('rejects %s with a safe error', (_description, input: UserSelfInput) => {
    expect(() => toUserSelfResponse(input))
      .toThrow(UserSelfResponseError)
  })

  it.each([
    ['non-string email', 123],
    ['malformed email', 'not-an-email'],
    ['noncanonical email', 'user@EXAMPLE.COM'],
  ])('rejects a %s with a safe error', (_description, emailNormalized) => {
    expect(() => toUserSelfResponse({
      emailNormalized,
      emailVerifiedAt: null,
    })).toThrow(UserSelfResponseError)
  })

  it.each([
    ['invalid Date', new Date(Number.NaN)],
    ['date string', '2026-03-05T10:15:30.000Z'],
    ['numeric timestamp', 1_772_710_530_000],
  ])('rejects an invalid verification value (%s)', (_description, emailVerifiedAt) => {
    expect(() => toUserSelfResponse({
      emailNormalized: 'user@example.com',
      emailVerifiedAt,
    })).toThrow(UserSelfResponseError)
  })

  it('does not mutate the source object', () => {
    const source = {
      emailNormalized: 'user@example.com',
      emailVerifiedAt: VERIFIED_AT,
      passwordHash: SYNTHETIC_HASH,
      token: SYNTHETIC_TOKEN,
    }
    const originalDate = source.emailVerifiedAt

    toUserSelfResponse(source)

    expect(source.emailNormalized).toBe('user@example.com')
    expect(source.emailVerifiedAt).toBe(originalDate)
    expect(source.passwordHash).toBe(SYNTHETIC_HASH)
    expect(source.token).toBe(SYNTHETIC_TOKEN)
  })

  it('does not expose malformed sensitive input in its error', () => {
    const sensitiveEmail = 'private-email-value-sentinel'
    const sensitiveHash = 'private-hash-value-sentinel'
    const malformedInput = {
      emailNormalized: sensitiveEmail,
      emailVerifiedAt: sensitiveHash,
    }
    let thrown: unknown

    try {
      toUserSelfResponse(malformedInput)
    } catch (error) {
      thrown = error
    }

    expect(thrown).toBeInstanceOf(UserSelfResponseError)
    if (!(thrown instanceof Error)) {
      throw new Error('Expected a safe user response error')
    }

    expect(thrown.message).toBe('User self response data is invalid')
    expect(thrown.message).not.toContain(sensitiveEmail)
    expect(thrown.message).not.toContain(sensitiveHash)
  })
})
