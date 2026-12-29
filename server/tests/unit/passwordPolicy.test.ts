import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  normalizePasswordInput,
  PasswordPolicyError,
  validateNewPassword,
} from '../../src/modules/auth/password.policy.js'

const controlCharacters = [
  ...Array.from({ length: 0x20 }, (_, codeUnit) => {
    const codePoint = codeUnit.toString(16).padStart(4, '0')
    return [`C0 U+${codePoint}`, String.fromCharCode(codeUnit)] as const
  }),
  ['DEL U+007F', '\u007F'] as const,
  ...Array.from({ length: 0x20 }, (_, offset) => {
    const codeUnit = 0x80 + offset
    const codePoint = codeUnit.toString(16).padStart(4, '0')
    return [`C1 U+${codePoint}`, String.fromCharCode(codeUnit)] as const
  }),
]

afterEach(() => {
  vi.restoreAllMocks()
})

describe('password policy', () => {
  describe('normalization and preservation', () => {
    it.each([
      ['ASCII', 'correct horse battery staple'],
      ['Unicode', 'pässwörd 密碼'],
      ['emoji surrogate pair', 'rocket 🚀'],
      ['combining character', 'cafe\u0301'],
      ['zero-width joiner sequence', '👩‍💻'],
      ['format and private-use characters', 'a\u200Db\uE000'],
      ['short password', 'x'],
    ])('accepts %s input', (_description, input) => {
      expect(normalizePasswordInput(input)).toBe(input.normalize('NFC'))
    })

    it('normalizes canonically equivalent input to NFC and is idempotent', () => {
      const decomposed = 'cafe\u0301'
      const composed = 'café'

      expect(normalizePasswordInput(decomposed)).toBe(composed)
      expect(normalizePasswordInput(composed)).toBe(composed)
      expect(normalizePasswordInput(normalizePasswordInput(decomposed)))
        .toBe(composed)
    })

    it('uses NFC rather than NFKC', () => {
      const fullWidth = 'ＡＢＣ'

      expect(fullWidth.normalize('NFKC')).toBe('ABC')
      expect(normalizePasswordInput(fullWidth)).toBe(fullWidth)
    })

    it('preserves leading, trailing, and internal spaces', () => {
      const input = '  pass phrase  '

      expect(normalizePasswordInput(input)).toBe(input)
    })

    it('preserves case and punctuation', () => {
      const input = 'PaSs!#$%&\'()*+,-./:;<=>?@[\\]^_`{|}~'

      expect(normalizePasswordInput(input)).toBe(input)
    })
  })

  describe('validateNewPassword', () => {
    describe('code-point length boundaries', () => {
      it('rejects 14 ASCII code points', () => {
        expect(() => validateNewPassword('a'.repeat(14)))
          .toThrow(PasswordPolicyError)
      })

      it('accepts 15 ASCII code points', () => {
        const input = 'a'.repeat(15)

        expect(Array.from(input)).toHaveLength(15)
        expect(validateNewPassword(input)).toBe(input)
      })

      it('accepts 128 ASCII code points', () => {
        const input = 'a'.repeat(128)

        expect(Array.from(input)).toHaveLength(128)
        expect(validateNewPassword(input)).toBe(input)
      })

      it('rejects 129 ASCII code points independently of the byte limit', () => {
        const input = 'a'.repeat(129)

        expect(Buffer.byteLength(input, 'utf8')).toBe(129)
        expect(() => validateNewPassword(input))
          .toThrow(PasswordPolicyError)
      })

      it('counts emoji as Unicode code points rather than UTF-16 code units', () => {
        const belowMinimum = '😀'.repeat(14)
        const atMinimum = '😀'.repeat(15)

        expect(belowMinimum.length).toBe(28)
        expect(Array.from(belowMinimum)).toHaveLength(14)
        expect(() => validateNewPassword(belowMinimum))
          .toThrow(PasswordPolicyError)

        expect(atMinimum.length).toBe(30)
        expect(Array.from(atMinimum)).toHaveLength(15)
        expect(validateNewPassword(atMinimum)).toBe(atMinimum)
      })

      it('accepts exactly 128 four-byte emoji at the 512-byte limit', () => {
        const input = '😀'.repeat(128)

        expect(Array.from(input)).toHaveLength(128)
        expect(Buffer.byteLength(input, 'utf8')).toBe(512)
        expect(validateNewPassword(input)).toBe(input)
      })
    })

    describe('normalization and preservation', () => {
      it('counts code points after NFC reduces 15 to 14', () => {
        const input = `${'a'.repeat(13)}e\u0301`
        const normalized = normalizePasswordInput(input)

        expect(Array.from(input)).toHaveLength(15)
        expect(Array.from(normalized)).toHaveLength(14)
        expect(() => validateNewPassword(input))
          .toThrow(PasswordPolicyError)
      })

      it('accepts input after NFC reduces 129 to 128 code points', () => {
        const input = `${'a'.repeat(127)}e\u0301`
        const normalized = normalizePasswordInput(input)

        expect(Array.from(input)).toHaveLength(129)
        expect(Array.from(normalized)).toHaveLength(128)
        expect(validateNewPassword(input)).toBe(normalized)
      })

      it('returns identical output for canonically equivalent valid passwords', () => {
        const decomposed = `${'a'.repeat(14)}e\u0301`
        const composed = `${'a'.repeat(14)}é`

        expect(validateNewPassword(decomposed))
          .toBe(validateNewPassword(composed))
      })

      it('preserves leading, trailing, and internal spaces', () => {
        const input = `  ${'pass phrase '.repeat(2)}  `

        expect(Array.from(normalizePasswordInput(input)).length).toBeGreaterThanOrEqual(15)
        expect(validateNewPassword(input)).toBe(input)
      })

      it.each([
        ['lowercase-only', 'a'.repeat(15)],
        ['digits-only', '7'.repeat(15)],
        ['punctuation-only', '!'.repeat(15)],
        ['passphrase', 'correct horse battery staple'],
        ['mixed Unicode', `${'密碼'.repeat(8)}🚀`],
      ])('accepts %s input without composition rules', (_description, input) => {
        expect(validateNewPassword(input)).toBe(input)
      })

      it('does not truncate or transform valid input beyond NFC normalization', () => {
        const input = `Aa!${'x'.repeat(12)}  `

        expect(validateNewPassword(input)).toBe(input)
        expect(() => validateNewPassword(`${input}x`.repeat(10)))
          .toThrow(PasswordPolicyError)
      })

      it('reuses normalization exactly once', () => {
        const normalize = vi.spyOn(String.prototype, 'normalize')
        const input = 'A'.repeat(15)

        expect(validateNewPassword(input)).toBe(input)
        expect(normalize).toHaveBeenCalledTimes(1)
        expect(normalize).toHaveBeenCalledWith('NFC')
      })

      it('keeps short-input acceptance in normalizePasswordInput', () => {
        expect(normalizePasswordInput('x')).toBe('x')
      })
    })

    describe('invalid input and safe errors', () => {
      it.each([
        ['undefined', undefined],
        ['number', 15],
        ['object', { password: 'synthetic-sensitive-input' }],
        ['malformed Unicode', `${'a'.repeat(14)}\uD800`],
      ])('propagates a safe policy error for %s', (_description, input) => {
        expect(() => validateNewPassword(input))
          .toThrow(PasswordPolicyError)
      })

      it('does not include a rejected sensitive password in errors or serialization', () => {
        const sensitiveInput = 'SensitiveValue'
        let thrown: unknown

        try {
          validateNewPassword(sensitiveInput)
        } catch (error) {
          thrown = error
        }

        expect(thrown).toBeInstanceOf(PasswordPolicyError)
        if (!(thrown instanceof PasswordPolicyError)) {
          throw new Error('Expected a safe password policy error')
        }

        expect(thrown.code).toBe('INVALID_PASSWORD_INPUT')
        expect(thrown.message).toBe('Password input is invalid')
        expect(thrown.message).not.toContain(sensitiveInput)
        expect(String(thrown)).not.toContain(sensitiveInput)
        expect(JSON.stringify(thrown)).not.toContain(sensitiveInput)
      })
    })
  })

  describe('invalid input', () => {
    it.each([
      ['undefined', undefined],
      ['null', null],
      ['number', 42],
      ['boolean', true],
      ['bigint', 42n],
      ['symbol', Symbol('password')],
      ['array', ['password']],
      ['object', { password: 'synthetic-secret' }],
      ['empty string', ''],
    ])('rejects %s', (_description, input) => {
      expect(() => normalizePasswordInput(input))
        .toThrow(PasswordPolicyError)
    })

    it('does not coerce malicious objects', () => {
      const toString = vi.fn(() => 'synthetic-secret')
      const toPrimitive = vi.fn(() => 'synthetic-secret')
      const input = {
        toString,
        [Symbol.toPrimitive]: toPrimitive,
      }

      expect(() => normalizePasswordInput(input))
        .toThrow(PasswordPolicyError)
      expect(toString).not.toHaveBeenCalled()
      expect(toPrimitive).not.toHaveBeenCalled()
    })

    it.each(controlCharacters)('rejects %s control characters', (_label, control) => {
      expect(() => normalizePasswordInput(`before${control}after`))
        .toThrow(PasswordPolicyError)
    })

    it.each([
      ['unpaired high surrogate', '\uD800'],
      ['high surrogate followed by non-low surrogate', '\uD800x'],
      ['unpaired low surrogate', '\uDC00'],
      ['low surrogate followed by high surrogate', '\uDC00\uD800'],
    ])('rejects %s', (_description, input) => {
      expect(() => normalizePasswordInput(input))
        .toThrow(PasswordPolicyError)
    })
  })

  describe('length boundaries and processing order', () => {
    it('enforces the raw UTF-16 code-unit limit before normalization', () => {
      const atLimit = 'a'.repeat(1_024)
      const beyondLimit = 'a'.repeat(1_025)
      const normalize = vi.spyOn(String.prototype, 'normalize')

      expect(atLimit.length).toBe(1_024)
      expect(beyondLimit.length).toBe(1_025)
      expect(() => normalizePasswordInput(atLimit))
        .toThrow(PasswordPolicyError)
      expect(normalize).toHaveBeenCalledTimes(1)

      normalize.mockClear()
      expect(() => normalizePasswordInput(beyondLimit))
        .toThrow(PasswordPolicyError)
      expect(normalize).not.toHaveBeenCalled()
    })

    it('rejects malformed Unicode and controls before normalization', () => {
      const normalize = vi.spyOn(String.prototype, 'normalize')

      expect(() => normalizePasswordInput('\uD800'))
        .toThrow(PasswordPolicyError)
      expect(() => normalizePasswordInput('bad\u0000input'))
        .toThrow(PasswordPolicyError)
      expect(normalize).not.toHaveBeenCalled()
    })

    it('accepts exactly 512 normalized UTF-8 bytes', () => {
      const input = 'é'.repeat(256)

      expect(Buffer.byteLength(input, 'utf8')).toBe(512)
      expect(normalizePasswordInput(input)).toBe(input)
    })

    it('rejects 513 normalized UTF-8 bytes', () => {
      const input = `${'é'.repeat(256)}a`

      expect(Buffer.byteLength(input, 'utf8')).toBe(513)
      expect(() => normalizePasswordInput(input))
        .toThrow(PasswordPolicyError)
    })
  })

  describe('safe errors', () => {
    it('uses a stable safe class, code, message, and serialization', () => {
      const error = new PasswordPolicyError()
      const sensitiveValue = 'synthetic-password-never-expose'
      const rejectedInput = `${sensitiveValue}${'a'.repeat(1_025)}`
      let thrown: unknown

      try {
        normalizePasswordInput(rejectedInput)
      } catch (caughtError) {
        thrown = caughtError
      }

      expect(thrown).toBeInstanceOf(PasswordPolicyError)
      if (!(thrown instanceof PasswordPolicyError)) {
        throw new Error('Expected a safe password policy error')
      }

      expect(error.name).toBe('PasswordPolicyError')
      expect(error.code).toBe('INVALID_PASSWORD_INPUT')
      expect(error.message).toBe('Password input is invalid')
      expect(thrown.message).toBe(error.message)
      expect(JSON.stringify(thrown)).not.toContain(sensitiveValue)
      expect(String(thrown)).not.toContain(sensitiveValue)
    })
  })
})
