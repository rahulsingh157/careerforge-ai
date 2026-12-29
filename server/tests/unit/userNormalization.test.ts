import { describe, expect, it } from 'vitest'
import {
  EmailNormalizationError,
  normalizeEmail,
} from '../../src/modules/users/user.normalization.js'

describe('normalizeEmail', () => {
  describe('valid normalization', () => {
    it.each([
      ['standard email', 'user@example.com', 'user@example.com'],
      ['uppercase domain', 'user@EXAMPLE.COM', 'user@example.com'],
      ['mixed-case domain', 'user@ExAmPlE.CoM', 'user@example.com'],
      ['preserved uppercase local part', 'Rahul@example.com', 'Rahul@example.com'],
      ['surrounding spaces', '  user@example.com  ', 'user@example.com'],
      ['plus-addressing', 'rahul+jobs@example.com', 'rahul+jobs@example.com'],
      ['dotted local part', 'rahul.singh@example.com', 'rahul.singh@example.com'],
      ['underscore and hyphen local part', 'first_last-name@example.com', 'first_last-name@example.com'],
      ['valid subdomains', 'user@mail.eu.example.com', 'user@mail.eu.example.com'],
      ['internationalized domain', 'user@bücher.de', 'user@xn--bcher-kva.de'],
      ['punycode domain', 'user@xn--bcher-kva.de', 'user@xn--bcher-kva.de'],
    ])('normalizes %s', (_description, input, expected) => {
      expect(normalizeEmail(input)).toBe(expected)
    })

    it('supports the ASCII dot-atom punctuation subset', () => {
      const punctuation = "!#$%&'*+-/=?^_`{|}~"

      expect(normalizeEmail(`user${punctuation}@example.com`))
        .toBe(`user${punctuation}@example.com`)
    })

    it('normalizes supported equivalent Unicode domain separators', () => {
      expect(normalizeEmail('user@example。com'))
        .toBe('user@example.com')
    })
  })

  describe('invalid primitive inputs', () => {
    it.each([
      ['undefined', undefined],
      ['null', null],
      ['number', 42],
      ['boolean', true],
      ['array', ['user@example.com']],
      ['object', { email: 'user@example.com' }],
      ['operator-shaped object', { $gt: 'user@example.com' }],
      ['empty string', ''],
      ['whitespace-only string', '   '],
    ])('rejects %s', (_description, input) => {
      expect(() => normalizeEmail(input)).toThrow(EmailNormalizationError)
    })
  })

  describe('invalid email structure', () => {
    it.each([
      ['missing @', 'user.example.com'],
      ['multiple @ characters', 'user@@example.com'],
      ['empty local part', '@example.com'],
      ['empty domain', 'user@'],
      ['local internal whitespace', 'user name@example.com'],
      ['domain internal whitespace', 'user@example .com'],
      ['leading local dot', '.user@example.com'],
      ['trailing local dot', 'user.@example.com'],
      ['consecutive local dots', 'user..name@example.com'],
      ['quoted local part', '"user"@example.com'],
      ['display-name syntax', 'User Name <user@example.com>'],
      ['angle-bracket syntax', '<user@example.com>'],
      ['unsupported Unicode local part', 'üser@example.com'],
      ['localhost', 'user@localhost'],
      ['single-label domain', 'user@example'],
    ])('rejects %s', (_description, input) => {
      expect(() => normalizeEmail(input)).toThrow(EmailNormalizationError)
    })
  })

  describe('invalid domains', () => {
    it.each([
      ['IPv4 address', 'user@192.0.2.1'],
      ['dotted numeric address', 'user@127.1'],
      ['IPv6 literal', 'user@[2001:db8::1]'],
      ['domain with port', 'user@example.com:443'],
      ['domain with path', 'user@example.com/path'],
      ['domain with backslash', 'user@example.com\\path'],
      ['domain with query string', 'user@example.com?next=home'],
      ['domain with fragment', 'user@example.com#section'],
      ['percent-encoded domain', 'user@example%2ecom'],
      ['consecutive domain dots', 'user@example..com'],
      ['leading domain dot', 'user@.example.com'],
      ['trailing domain dot', 'user@example.com.'],
      ['domain underscore', 'user@exam_ple.com'],
      ['leading label hyphen', 'user@-example.com'],
      ['trailing label hyphen', 'user@example-.com'],
      ['invalid IDNA label', 'user@xn--.com'],
    ])('rejects %s', (_description, input) => {
      expect(() => normalizeEmail(input)).toThrow(EmailNormalizationError)
    })
  })

  describe('length boundaries', () => {
    it('accepts a 64-byte local part', () => {
      const localPart = 'a'.repeat(64)

      expect(normalizeEmail(`${localPart}@example.com`))
        .toBe(`${localPart}@example.com`)
    })

    it('rejects a 65-byte local part', () => {
      expect(() => normalizeEmail(`${'a'.repeat(65)}@example.com`))
        .toThrow(EmailNormalizationError)
    })

    it('accepts a 63-byte domain label', () => {
      const domain = `${'a'.repeat(63)}.com`

      expect(normalizeEmail(`user@${domain}`)).toBe(`user@${domain}`)
    })

    it('rejects a 64-byte domain label', () => {
      const domain = `${'a'.repeat(64)}.com`

      expect(() => normalizeEmail(`user@${domain}`))
        .toThrow(EmailNormalizationError)
    })

    it('accepts a 254-byte normalized email', () => {
      const domain = [
        'a'.repeat(63),
        'b'.repeat(63),
        'c'.repeat(63),
        'd'.repeat(60),
      ].join('.')
      const email = `u@${domain}`

      expect(email.length).toBe(254)
      expect(normalizeEmail(email)).toBe(email)
    })

    it('rejects a 255-byte normalized email', () => {
      const domain = [
        'a'.repeat(63),
        'b'.repeat(63),
        'c'.repeat(63),
        'd'.repeat(61),
      ].join('.')

      expect(`u@${domain}`.length).toBe(255)
      expect(() => normalizeEmail(`u@${domain}`))
        .toThrow(EmailNormalizationError)
    })

    it('enforces the raw input bound before trimming', () => {
      const email = 'user@example.com'
      const rawAtLimit = email.padStart(1_024, ' ')
      const rawBeyondLimit = email.padStart(1_025, ' ')

      expect(rawAtLimit.length).toBe(1_024)
      expect(rawBeyondLimit.length).toBe(1_025)
      expect(rawAtLimit.trim()).toBe(rawBeyondLimit.trim())
      expect(normalizeEmail(rawAtLimit)).toBe(email)
      expect(() => normalizeEmail(rawBeyondLimit))
        .toThrow(EmailNormalizationError)
    })

    it('checks the canonical label length after IDNA conversion', () => {
      const unicodeLabel = 'ü'.repeat(58)

      expect(() => normalizeEmail(`user@${unicodeLabel}.com`))
        .toThrow(EmailNormalizationError)
    })

    it('accepts an IDNA label that canonicalizes to 63 bytes', () => {
      const unicodeLabel = 'ü'.repeat(57)
      const expectedLabel = 'xn--td' + 'a'.repeat(57)

      expect(normalizeEmail(`user@${unicodeLabel}.com`))
        .toBe(`user@${expectedLabel}.com`)
    })

    it('checks the canonical domain length after IDNA conversion', () => {
      const unicodeLabels = Array.from({ length: 4 }, () => 'ü'.repeat(57))
      const unicodeDomain = unicodeLabels.join('.')

      expect(() => normalizeEmail(`u@${unicodeDomain}`))
        .toThrow(EmailNormalizationError)
    })
  })

  describe('control characters and error safety', () => {
    it.each([
      ['carriage return', 'user@example.com\r'],
      ['line feed', '\nuser@example.com'],
      ['NUL', 'user\u0000@example.com'],
      ['embedded control', 'user\u001F@example.com'],
      ['DEL', 'user@example.com\u007F'],
      ['C1 control', 'user\u0085@example.com'],
      ['Unicode line separator', '\u2028user@example.com'],
      ['Unicode paragraph separator', 'user@example.com\u2029'],
      ['header injection', 'user@example.com\r\nBcc:attacker@example.net'],
    ])('rejects %s before trimming', (_description, input) => {
      expect(() => normalizeEmail(input)).toThrow(EmailNormalizationError)
    })

    it('does not expose the supplied value or object data in errors', () => {
      const sensitiveValue = 'private-user@example.com'
      const maliciousInput = {
        email: sensitiveValue,
        token: 'synthetic-sensitive-value',
      }

      let thrown: unknown
      try {
        normalizeEmail(maliciousInput)
      } catch (error) {
        thrown = error
      }

      expect(thrown).toBeInstanceOf(EmailNormalizationError)
      if (!(thrown instanceof Error)) {
        throw new Error('Expected a safe email normalization error')
      }

      expect(thrown.message).toBe('Email address is invalid')
      expect(thrown.message).not.toContain(sensitiveValue)
      expect(thrown.message).not.toContain('synthetic-sensitive-value')
      expect(JSON.stringify(thrown)).not.toContain(sensitiveValue)
      expect(JSON.stringify(thrown)).not.toContain('synthetic-sensitive-value')
    })
  })

  describe('identity consistency', () => {
    it.each([
      ['domain case', 'rahul@EXAMPLE.COM', 'rahul@example.com'],
      ['IDN and punycode domain', 'rahul@bücher.de', 'rahul@xn--bcher-kva.de'],
      ['outer spaces', '  rahul@example.com ', 'rahul@example.com'],
    ])('normalizes equivalent %s inputs identically', (_description, first, second) => {
      expect(normalizeEmail(first)).toBe(normalizeEmail(second))
    })

    it.each([
      ['local-part case', 'Rahul@example.com', 'rahul@example.com'],
      ['plus-addressing', 'rahul@example.com', 'rahul+jobs@example.com'],
      ['local-part dots', 'rahulsingh@example.com', 'rahul.singh@example.com'],
    ])('preserves distinct identities for %s', (_description, first, second) => {
      expect(normalizeEmail(first)).not.toBe(normalizeEmail(second))
    })

    it.each([
      'user@example.com',
      'Rahul+jobs@EXAMPLE.COM',
      'user@bücher.de',
      'user@example。com',
    ])('is idempotent for %s', (input) => {
      const normalizedEmail = normalizeEmail(input)

      expect(normalizeEmail(normalizedEmail)).toBe(normalizedEmail)
    })
  })
})
