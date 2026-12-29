import { describe, expect, it } from 'vitest'
import {
  PasswordBlockedError,
  PasswordBlocklist,
  PasswordScreeningUnavailableError,
  screenNewPassword,
} from '../../src/modules/auth/password.blocklist.js'

describe('PasswordBlocklist', () => {
  it('rejects missing, empty, or invalid screening data', () => {
    for (const invalidData of [
      undefined,
      null,
      'not an array',
      [],
      [''],
      [15],
      ['malformed\uD800'],
      ['contains\u0000control'],
    ]) {
      expect(() => new PasswordBlocklist(invalidData))
        .toThrow(PasswordScreeningUnavailableError)
    }
  })

  it('does not expose screening entries through serialization or enumerable fields', () => {
    const secretEntry = 'synthetic-blocked-password'
    const blocklist = new PasswordBlocklist([secretEntry])

    expect(Object.keys(blocklist)).toEqual([])
    expect(JSON.stringify(blocklist)).not.toContain(secretEntry)
  })

  it('blocks an exact whole-password match after NFC normalization', () => {
    const decomposed = `${'a'.repeat(14)}e\u0301`
    const composed = `${'a'.repeat(14)}é`
    const blocklist = new PasswordBlocklist([decomposed])

    expect(() => screenNewPassword(composed, blocklist))
      .toThrow(PasswordBlockedError)
  })

  it('matches case-sensitively and does not reject substrings', () => {
    const blockedPassword = 'abcdefghijklmno'
    const blocklist = new PasswordBlocklist([blockedPassword])
    const caseVariant = 'ABCDEFGHIJKLMNO'
    const containingPassword = `prefix-${blockedPassword}-suffix`

    expect(screenNewPassword(caseVariant, blocklist)).toBe(caseVariant)
    expect(screenNewPassword(containingPassword, blocklist))
      .toBe(containingPassword)
    expect(() => screenNewPassword(blockedPassword, blocklist))
      .toThrow(PasswordBlockedError)
  })

  it('returns the complete validated NFC password when not blocked', () => {
    const decomposed = `${'phrase '.repeat(3)}cafe\u0301`
    const normalized = `${'phrase '.repeat(3)}café`
    const blocklist = new PasswordBlocklist(['not this phrase'])

    expect(screenNewPassword(decomposed, blocklist)).toBe(normalized)
  })

  it('fails closed when the screening boundary is missing', () => {
    expect(() => screenNewPassword('a'.repeat(15), undefined))
      .toThrow(PasswordScreeningUnavailableError)
  })

  it('uses safe fixed blocked and unavailable errors', () => {
    const blockedValue = 'SyntheticSensitiveBlockedPassword'
    let blockedError: unknown
    try {
      screenNewPassword(
        blockedValue,
        new PasswordBlocklist([blockedValue]),
      )
    } catch (error) {
      blockedError = error
    }

    expect(blockedError).toBeInstanceOf(PasswordBlockedError)
    if (!(blockedError instanceof PasswordBlockedError)) {
      throw new Error('Expected a safe blocked-password error')
    }

    expect(blockedError.code).toBe('PASSWORD_BLOCKED')
    expect(blockedError.message).toBe('Choose a different password')
    expect(String(blockedError)).not.toContain(blockedValue)
    expect(JSON.stringify(blockedError)).not.toContain(blockedValue)

    const unavailableError = new PasswordScreeningUnavailableError()
    expect(unavailableError.code).toBe('PASSWORD_SCREENING_UNAVAILABLE')
    expect(unavailableError.message).toBe('Password screening is unavailable')
    expect(JSON.stringify(unavailableError)).not.toContain(blockedValue)
  })
})
