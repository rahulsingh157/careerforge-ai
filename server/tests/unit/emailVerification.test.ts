import { ObjectId } from 'mongodb'
import { describe, expect, it } from 'vitest'
import {
  issueVerification,
  verificationDigest,
} from '../../src/modules/auth/emailVerification.js'

describe('email verification token', () => {
  it('returns independent random tokens and digest-only records', () => {
    const id = new ObjectId()
    const first = issueVerification(id)
    const second = issueVerification(id)
    expect(first.token).toMatch(/^[0-9a-f]{64}$/u)
    expect(first.token).not.toBe(second.token)
    expect(first.record.userId).toBe(id)
    expect(first.record.purpose).toBe('email_verification')
    expect(first.record.tokenHash).toBe(verificationDigest(first.token))
    expect(first.record.tokenHash).not.toBe(second.record.tokenHash)
    expect(JSON.stringify(first.record)).not.toContain(first.token)
  })

  it('expires after exactly 24 hours without sharing the input date', () => {
    const issued = new Date('2026-12-31T12:00:00Z')
    const { record } = issueVerification(new ObjectId(), issued)
    issued.setTime(0)
    expect(record.createdAt.toISOString()).toBe('2026-12-31T12:00:00.000Z')
    expect(record.expiresAt.toISOString()).toBe('2027-01-01T12:00:00.000Z')
  })

  it('rejects malformed input without coercion or trimming', () => {
    for (const input of [
      undefined, null, 42, { $gt: '' }, ['a'.repeat(64)], 'a'.repeat(63),
      'a'.repeat(65), 'A'.repeat(64), 'z'.repeat(64), 'a'.repeat(64) + '\n',
    ]) {
      expect(verificationDigest(input)).toBeNull()
    }
  })
})
