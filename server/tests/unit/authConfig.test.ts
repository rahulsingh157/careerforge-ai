import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  AuthConfigError,
  parseAuthConfig,
  type AuthConfigInput,
} from '../../src/config/auth.js'

const uppercaseSecret = '0123456789ABCDEF'.repeat(4)
const lowercaseSecret = 'abcdef0123456789'.repeat(4)

function validInput(overrides: AuthConfigInput = {}): AuthConfigInput {
  return {
    NODE_ENV: 'test',
    SESSION_SECRET: lowercaseSecret,
    ...overrides,
  }
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

describe('parseAuthConfig', () => {
  describe('valid configuration', () => {
    it.each(['development', 'test', 'production'] as const)(
      'parses the %s environment',
      (environment) => {
        const config = parseAuthConfig(validInput({ NODE_ENV: environment }))

        expect(config.environment).toBe(environment)
      },
    )

    it('defaults the environment to development when absent', () => {
      const config = parseAuthConfig({
        SESSION_SECRET: lowercaseSecret,
      })

      expect(config.environment).toBe('development')
      expect(config.sessionCookieName).toBe('careerforge.sid')
    })

    it('uses the default timeout values and converts them to milliseconds', () => {
      const config = parseAuthConfig(validInput())

      expect(config.sessionIdleTimeoutMinutes).toBe(30)
      expect(config.sessionAbsoluteTimeoutHours).toBe(12)
      expect(config.sessionIdleTimeoutMs).toBe(1_800_000)
      expect(config.sessionAbsoluteTimeoutMs).toBe(43_200_000)
    })

    it('parses explicit valid timeout values and converts them to milliseconds', () => {
      const config = parseAuthConfig(validInput({
        SESSION_IDLE_TIMEOUT_MINUTES: '45',
        SESSION_ABSOLUTE_TIMEOUT_HOURS: '2',
      }))

      expect(config.sessionIdleTimeoutMinutes).toBe(45)
      expect(config.sessionAbsoluteTimeoutHours).toBe(2)
      expect(config.sessionIdleTimeoutMs).toBe(2_700_000)
      expect(config.sessionAbsoluteTimeoutMs).toBe(7_200_000)
    })

    it.each([uppercaseSecret, lowercaseSecret])(
      'accepts a valid hexadecimal secret',
      (secret) => {
        expect(parseAuthConfig(validInput({ SESSION_SECRET: secret })).sessionSecret)
          .toBe(secret)
      },
    )
  })

  describe('session secret validation', () => {
    it.each([
      ['missing', undefined],
      ['empty', ''],
      ['short', lowercaseSecret.slice(1)],
      ['too long', `${lowercaseSecret}0`],
      ['non-hexadecimal', `${lowercaseSecret.slice(0, 63)}g`],
      ['leading whitespace', ` ${lowercaseSecret}`],
      ['trailing whitespace', `${lowercaseSecret} `],
      ['null', null],
      ['number', 123],
      ['boolean', false],
      ['repeated-character placeholder', 'a'.repeat(64)],
    ])('rejects a %s secret', (_description, secret) => {
      expect(() => parseAuthConfig(validInput({ SESSION_SECRET: secret })))
        .toThrow(AuthConfigError)
    })

    it('does not expose a rejected secret in the error message or serialization', () => {
      const suppliedSecret = `secret:${lowercaseSecret}`
      let thrown: unknown

      try {
        parseAuthConfig(validInput({ SESSION_SECRET: suppliedSecret }))
      } catch (error) {
        thrown = error
      }

      expect(thrown).toBeInstanceOf(AuthConfigError)
      if (!(thrown instanceof Error)) {
        throw new Error('Expected a safe authentication configuration error')
      }

      expect(thrown.message).not.toContain(suppliedSecret)
      expect(JSON.stringify(thrown)).not.toContain(suppliedSecret)
      expect(thrown.message).toContain('SESSION_SECRET')
    })
  })

  describe('timeout validation', () => {
    const invalidTimeouts: readonly unknown[] = [
      '0',
      '-1',
      '1.5',
      '',
      ' ',
      ' 1',
      '1 ',
      '1e2',
      '0x10',
      'Infinity',
      'NaN',
      null,
      true,
      1,
      Number.POSITIVE_INFINITY,
      Number.NaN,
    ]

    it.each(invalidTimeouts)(
      'rejects invalid idle timeout %j',
      (value) => {
        expect(() => parseAuthConfig(validInput({
          SESSION_IDLE_TIMEOUT_MINUTES: value,
        }))).toThrow(AuthConfigError)
      },
    )

    it.each(invalidTimeouts)(
      'rejects invalid absolute timeout %j',
      (value) => {
        expect(() => parseAuthConfig(validInput({
          SESSION_ABSOLUTE_TIMEOUT_HOURS: value,
        }))).toThrow(AuthConfigError)
      },
    )

    it('accepts minimum timeout boundaries with a valid cross-field relation', () => {
      const config = parseAuthConfig(validInput({
        SESSION_IDLE_TIMEOUT_MINUTES: '1',
        SESSION_ABSOLUTE_TIMEOUT_HOURS: '1',
      }))

      expect(config.sessionIdleTimeoutMs).toBe(60_000)
      expect(config.sessionAbsoluteTimeoutMs).toBe(3_600_000)
    })

    it('accepts maximum timeout boundaries with compatible values', () => {
      const config = parseAuthConfig(validInput({
        SESSION_IDLE_TIMEOUT_MINUTES: '1440',
        SESSION_ABSOLUTE_TIMEOUT_HOURS: '168',
      }))

      expect(config.sessionIdleTimeoutMinutes).toBe(1440)
      expect(config.sessionAbsoluteTimeoutHours).toBe(168)
      expect(config.sessionIdleTimeoutMs).toBe(86_400_000)
      expect(config.sessionAbsoluteTimeoutMs).toBe(604_800_000)
    })

    it.each([
      ['idle below minimum', '0', '12'],
      ['idle above maximum', '1441', '168'],
      ['absolute below minimum', '1', '0'],
      ['absolute above maximum', '1', '169'],
    ])('rejects %s', (_description, idle, absolute) => {
      expect(() => parseAuthConfig(validInput({
        SESSION_IDLE_TIMEOUT_MINUTES: idle,
        SESSION_ABSOLUTE_TIMEOUT_HOURS: absolute,
      }))).toThrow(AuthConfigError)
    })

    it.each([
      ['equal', '60', '1'],
      ['greater', '61', '1'],
    ])('rejects an idle timeout that is %s than the absolute timeout', (
      _description,
      idle,
      absolute,
    ) => {
      expect(() => parseAuthConfig(validInput({
        SESSION_IDLE_TIMEOUT_MINUTES: idle,
        SESSION_ABSOLUTE_TIMEOUT_HOURS: absolute,
      }))).toThrow(/SESSION_IDLE_TIMEOUT_MINUTES/)
    })

    it('does not expose a valid secret in errors caused by an invalid timeout', () => {
      const suppliedSecret = lowercaseSecret
      let thrown: unknown

      try {
        parseAuthConfig(validInput({
          SESSION_SECRET: suppliedSecret,
          SESSION_IDLE_TIMEOUT_MINUTES: 'not-a-timeout',
        }))
      } catch (error) {
        thrown = error
      }

      expect(thrown).toBeInstanceOf(AuthConfigError)
      if (!(thrown instanceof Error)) {
        throw new Error('Expected a safe authentication configuration error')
      }

      expect(thrown.message).not.toContain(suppliedSecret)
    })
  })

  describe('cookie security policy', () => {
    it('uses the production cookie name and secure attributes', () => {
      const config = parseAuthConfig(validInput({ NODE_ENV: 'production' }))

      expect(config.sessionCookieName).toBe('__Host-careerforge.sid')
      expect(config.sessionCookie.secure).toBe(true)
    })

    it.each(['development', 'test'] as const)(
      'uses local cookie attributes in %s',
      (environment) => {
        const config = parseAuthConfig(validInput({ NODE_ENV: environment }))

        expect(config.sessionCookieName).toBe('careerforge.sid')
        expect(config.sessionCookie.secure).toBe(false)
      },
    )

    it('always enables HttpOnly and SameSite lax with path / and no Domain', () => {
      for (const environment of ['development', 'test', 'production'] as const) {
        const { sessionCookie } = parseAuthConfig(
          validInput({ NODE_ENV: environment }),
        )

        expect(sessionCookie.httpOnly).toBe(true)
        expect(sessionCookie.sameSite).toBe('lax')
        expect(sessionCookie.path).toBe('/')
        expect(sessionCookie).not.toHaveProperty('domain')
      }
    })

    it('does not allow unrelated input to override cookie policy', () => {
      const config = parseAuthConfig(validInput({
        NODE_ENV: 'production',
        COOKIE_HTTP_ONLY: false,
        COOKIE_SECURE: false,
        DISABLE_CSRF: true,
      }))

      expect(config.sessionCookieName).toBe('__Host-careerforge.sid')
      expect(config.sessionCookie).toEqual({
        httpOnly: true,
        secure: true,
        sameSite: 'lax',
        path: '/',
      })
    })

    it.each([null, 'staging', false, 1])(
      'rejects invalid runtime environment %j',
      (environment) => {
        expect(() => parseAuthConfig(validInput({ NODE_ENV: environment })))
          .toThrow(AuthConfigError)
      },
    )
  })

  describe('parser safety and isolation', () => {
    it('does not expose unrelated input values in the parsed configuration', () => {
      const privateValue = 'synthetic-unrelated-environment-value'
      const config = parseAuthConfig(validInput({
        MONGODB_URI: privateValue,
        OTHER_SETTING: privateValue,
      }))

      expect(config).not.toHaveProperty('MONGODB_URI')
      expect(config).not.toHaveProperty('OTHER_SETTING')
      expect(JSON.stringify(config)).not.toContain(privateValue)
    })

    it('does not mutate the supplied input', () => {
      const input = {
        ...validInput(),
        EXTRA_SETTING: 'unchanged',
      }
      const original = { ...input }

      parseAuthConfig(input)

      expect(input).toEqual(original)
    })

    it('returns independent frozen cookie configuration for each call', () => {
      const first = parseAuthConfig(validInput())
      const second = parseAuthConfig(validInput())

      expect(first).not.toBe(second)
      expect(first.sessionCookie).not.toBe(second.sessionCookie)
      expect(Object.isFrozen(first)).toBe(true)
      expect(Object.isFrozen(first.sessionCookie)).toBe(true)
      expect(Object.isFrozen(second.sessionCookie)).toBe(true)

      const secretDescriptor = Object.getOwnPropertyDescriptor(first, 'sessionSecret')
      expect(secretDescriptor).toMatchObject({
        enumerable: false,
        writable: false,
        configurable: false,
      })
    })

    it('keeps the session secret accessible but excludes it from enumerable serialization', () => {
      const config = parseAuthConfig(validInput())
      const spreadConfig = { ...config }
      const serializedConfig = JSON.stringify(config)
      const configEntries = Object.entries(config)

      expect(config.sessionSecret).toBe(lowercaseSecret)
      expect(serializedConfig).not.toContain(lowercaseSecret)
      expect(serializedConfig).not.toContain('sessionSecret')
      expect(Object.keys(config)).not.toContain('sessionSecret')
      expect(configEntries.some(([key]) => key === 'sessionSecret')).toBe(false)
      expect(configEntries.flat()).not.toContain(lowercaseSecret)
      expect(spreadConfig).not.toHaveProperty('sessionSecret')
      expect(spreadConfig.environment).toBe(config.environment)
      expect(spreadConfig.sessionCookieName).toBe(config.sessionCookieName)
    })

    it('does not log configuration values when parsing succeeds', () => {
      const log = vi.spyOn(console, 'log').mockImplementation(() => undefined)

      parseAuthConfig(validInput())

      expect(log).not.toHaveBeenCalled()
    })

    it('can be imported without reading environment variables', async () => {
      vi.stubEnv('SESSION_SECRET', '')
      vi.resetModules()

      try {
        const authConfig = await import('../../src/config/auth.js')

        expect(authConfig.parseAuthConfig(validInput()).environment).toBe('test')
      } finally {
        vi.resetModules()
      }
    })
  })
})
