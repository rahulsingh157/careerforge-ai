import dotenv from 'dotenv'
import { describe, expect, it, vi } from 'vitest'
import { parseEnvironment } from '../../src/config/env.js'

const syntheticSecret = 'abcdef0123456789'.repeat(4)

function withSyntheticAuth(
  input: Record<string, string | undefined> = {},
): Record<string, string | undefined> {
  return {
    SESSION_SECRET: syntheticSecret,
    SESSION_IDLE_TIMEOUT_MINUTES: '30',
    SESSION_ABSOLUTE_TIMEOUT_HOURS: '12',
    ...input,
  }
}

describe('parseEnvironment', () => {
  it('uses default development configuration', () => {
    const environment = parseEnvironment(withSyntheticAuth())

    expect(environment.PORT).toBe(5000)
    expect(environment.NODE_ENV).toBe('development')
    expect(environment.CORS_ORIGIN).toBe('http://localhost:5173')
    expect(environment.LOG_LEVEL).toBe('info')
  })

  it('provides nested authentication configuration', () => {
    const environment = parseEnvironment(withSyntheticAuth())

    expect(environment.auth.sessionSecret).toBe(syntheticSecret)
    expect(environment.auth.sessionIdleTimeoutMinutes).toBe(30)
    expect(environment.auth.sessionAbsoluteTimeoutHours).toBe(12)
    expect(environment.auth.sessionIdleTimeoutMs).toBe(1_800_000)
    expect(environment.auth.sessionAbsoluteTimeoutMs).toBe(43_200_000)
    expect(environment.auth.sessionCookieName).toBe('careerforge.sid')
  })

  it('uses authentication timeout defaults when optional values are omitted', () => {
    const environment = parseEnvironment({
      SESSION_SECRET: syntheticSecret,
    })

    expect(environment.auth.sessionIdleTimeoutMinutes).toBe(30)
    expect(environment.auth.sessionAbsoluteTimeoutHours).toBe(12)
    expect(environment.auth.sessionIdleTimeoutMs).toBe(1_800_000)
    expect(environment.auth.sessionAbsoluteTimeoutMs).toBe(43_200_000)
  })

  it('preserves the nested auth secret property descriptor', () => {
    const environment = parseEnvironment(withSyntheticAuth())
    const descriptor = Object.getOwnPropertyDescriptor(
      environment.auth,
      'sessionSecret',
    )

    expect(descriptor).toMatchObject({
      enumerable: false,
      writable: false,
      configurable: false,
    })
    expect(Object.isFrozen(environment.auth)).toBe(true)
  })

  it('does not expose the session secret through JSON or root environment fields', () => {
    const environment = parseEnvironment(withSyntheticAuth())
    const serialized = JSON.stringify(environment)

    expect(serialized).not.toContain(syntheticSecret)
    expect(serialized).not.toContain('sessionSecret')
    expect(environment).not.toHaveProperty('SESSION_SECRET')
  })

  it('accepts explicit timeout values', () => {
    const environment = parseEnvironment(withSyntheticAuth({
      SESSION_IDLE_TIMEOUT_MINUTES: '45',
      SESSION_ABSOLUTE_TIMEOUT_HOURS: '2',
    }))

    expect(environment.auth.sessionIdleTimeoutMinutes).toBe(45)
    expect(environment.auth.sessionAbsoluteTimeoutHours).toBe(2)
  })

  it.each(['development', 'test'] as const)(
    'uses the local cookie policy in %s',
    (environmentName) => {
      const environment = parseEnvironment(withSyntheticAuth({
        NODE_ENV: environmentName,
      }))

      expect(environment.auth.sessionCookieName).toBe('careerforge.sid')
      expect(environment.auth.sessionCookie.secure).toBe(false)
    },
  )

  it('uses the production cookie policy', () => {
    const environment = parseEnvironment(withSyntheticAuth({
      NODE_ENV: 'production',
      CORS_ORIGIN: 'https://careerforge.example.com',
    }))

    expect(environment.auth.sessionCookieName).toBe('__Host-careerforge.sid')
    expect(environment.auth.sessionCookie.secure).toBe(true)
  })

  it('rejects missing authentication secret', () => {
    expect(() => parseEnvironment({
      ...withSyntheticAuth(),
      SESSION_SECRET: undefined,
    })).toThrow('SESSION_SECRET')
  })

  it('rejects invalid authentication secret safely', () => {
    const suppliedSecret = `${syntheticSecret}invalid`

    try {
      parseEnvironment(withSyntheticAuth({ SESSION_SECRET: suppliedSecret }))
      throw new Error('Expected invalid auth secret to be rejected')
    } catch (error) {
      expect(error).toBeInstanceOf(Error)
      expect((error as Error).message).toContain('SESSION_SECRET')
      expect((error as Error).message).not.toContain(suppliedSecret)
    }
  })

  it.each([
    ['idle timeout', '0', '12'],
    ['idle timeout', '1441', '168'],
    ['absolute timeout', '1', '0'],
    ['absolute timeout', '1', '169'],
  ])('rejects invalid %s', (_description, idle, absolute) => {
    expect(() => parseEnvironment(withSyntheticAuth({
      SESSION_IDLE_TIMEOUT_MINUTES: idle,
      SESSION_ABSOLUTE_TIMEOUT_HOURS: absolute,
    }))).toThrow('Invalid environment configuration')
  })

  it('rejects an idle timeout not shorter than the absolute timeout', () => {
    expect(() => parseEnvironment(withSyntheticAuth({
      SESSION_IDLE_TIMEOUT_MINUTES: '60',
      SESSION_ABSOLUTE_TIMEOUT_HOURS: '1',
    }))).toThrow('SESSION_IDLE_TIMEOUT_MINUTES')
  })

  it('does not include unrelated values in the parsed environment', () => {
    const environment = parseEnvironment(withSyntheticAuth({
      UNRELATED_SECRET: 'synthetic-unrelated-value',
    }))

    expect(environment).not.toHaveProperty('UNRELATED_SECRET')
  })

  it('mocks dotenv while importing the module-level environment', async () => {
    const dotenvConfig = vi.mocked(dotenv.config)
    dotenvConfig.mockClear()

    const environmentModule = await importFreshEnvironment()

    expect(environmentModule.env.auth.sessionSecret).toBe(syntheticSecret)
    expect(dotenvConfig).toHaveBeenCalledOnce()
    expect(dotenvConfig).toHaveBeenCalledWith({
      path: expect.any(String),
      quiet: true,
    })
  })

  it('rejects module initialization when SESSION_SECRET is missing', async () => {
    await expect(importFreshEnvironment({}, ['SESSION_SECRET']))
      .rejects.toThrow('SESSION_SECRET')
  })

  it.each([
    ['secret', { SESSION_SECRET: 'invalid-synthetic-secret' }],
    ['timeout', { SESSION_IDLE_TIMEOUT_MINUTES: 'not-a-timeout' }],
  ])('rejects module initialization with invalid %s without leaking values', async (
    _kind,
    overrides,
  ) => {
    const unrelatedCredential = 'synthetic-unrelated-credential'
    const moduleError = await importFreshEnvironment({
      ...overrides,
      MONGODB_URI: unrelatedCredential,
    }).then(
      () => undefined,
      (error: unknown) => error,
    )

    expect(moduleError).toBeInstanceOf(Error)
    if (!(moduleError instanceof Error)) {
      throw new Error('Expected module environment initialization to fail')
    }

    expect(moduleError.message).not.toContain('invalid-synthetic-secret')
    expect(moduleError.message).not.toContain(syntheticSecret)
    expect(moduleError.message).not.toContain(unrelatedCredential)
  })

  it('imports successfully after an invalid module environment is restored', async () => {
    await expect(importFreshEnvironment({}, ['SESSION_SECRET']))
      .rejects.toThrow('SESSION_SECRET')

    const environmentModule = await importFreshEnvironment()

    expect(environmentModule.env.NODE_ENV).toBe('test')
    expect(environmentModule.env.auth.sessionSecret).toBe(syntheticSecret)
  })

  it('accepts a valid custom port', () => {
    expect(parseEnvironment(withSyntheticAuth({ PORT: '5055' })).PORT).toBe(5055)
  })

  async function importFreshEnvironment(
    overrides: Record<string, string> = {},
    missingKeys: string[] = [],
  ): Promise<typeof import('../../src/config/env.js')> {
    vi.resetModules()

    for (const [key, value] of Object.entries(overrides)) {
      vi.stubEnv(key, value)
    }
    for (const key of missingKeys) {
      delete process.env[key]
    }

    try {
      return await import('../../src/config/env.js')
    } finally {
      vi.unstubAllEnvs()
      process.env.NODE_ENV = 'test'
      process.env.PORT = '5000'
      process.env.CORS_ORIGIN = 'http://localhost:5173'
      process.env.LOG_LEVEL = 'info'
      process.env.SESSION_SECRET = syntheticSecret
      process.env.SESSION_IDLE_TIMEOUT_MINUTES = '30'
      process.env.SESSION_ABSOLUTE_TIMEOUT_HOURS = '12'
      delete process.env.MONGODB_URI
      vi.resetModules()
    }
  }

  it.each(['0', '-1', '65536', 'not-a-number'])(
    'rejects invalid port value %s',
    (port) => {
      expect(() => parseEnvironment(withSyntheticAuth({ PORT: port }))).toThrow(
        'Invalid environment configuration',
      )
    },
  )

  it('rejects an invalid NODE_ENV', () => {
    expect(() => parseEnvironment(withSyntheticAuth({ NODE_ENV: 'staging' }))).toThrow(
      'NODE_ENV',
    )
  })

  it('rejects an invalid CORS origin', () => {
    expect(() =>
      parseEnvironment(withSyntheticAuth({
        NODE_ENV: 'development',
        CORS_ORIGIN: 'ftp://example.com',
      })),
    ).toThrow('CORS_ORIGIN')
  })

  it('requires CORS_ORIGIN in production', () => {
    expect(() =>
      parseEnvironment(withSyntheticAuth({ NODE_ENV: 'production' })),
    ).toThrow('CORS_ORIGIN is required')
  })

  it('rejects a wildcard CORS origin in production', () => {
    expect(() =>
      parseEnvironment(withSyntheticAuth({
        NODE_ENV: 'production',
        CORS_ORIGIN: '*',
      })),
    ).toThrow('must not be a wildcard')
  })

  it('accepts a production HTTPS origin', () => {
    expect(
      parseEnvironment(withSyntheticAuth({
        NODE_ENV: 'production',
        CORS_ORIGIN: 'https://careerforge.example.com',
      })).CORS_ORIGIN,
    ).toBe('https://careerforge.example.com')
  })

  it.each([
    'mongodb+srv://fictional_user:fictional%40pass@cluster.example.test/careerforge?retryWrites=true&w=majority',
    'mongodb://fictional_user:fictional%40pass@db-a.example.test:27017/careerforge?tls=true&authSource=admin',
    'mongodb://fictional_user:fictional%40pass@db-a.example.test:27017,db-b.example.test:27017,db-c.example.test:27017/careerforge?tls=true&replicaSet=fictional-rs&authSource=admin',
  ])('accepts valid MongoDB URI formats and options', (uri) => {
    expect(parseEnvironment(withSyntheticAuth({ MONGODB_URI: uri })).MONGODB_URI).toBe(uri)
  })

  it('requires a MongoDB URI for actual server startup configuration', () => {
    expect(() =>
      parseEnvironment(withSyntheticAuth({}), { requireMongoUri: true }),
    ).toThrow('MONGODB_URI is required')
  })

  it('rejects invalid MongoDB URI protocols without exposing the value', () => {
    const invalidUri = 'https://private.example.com/secret'

    try {
      parseEnvironment(withSyntheticAuth({ MONGODB_URI: invalidUri }))
      throw new Error('Expected invalid URI to be rejected')
    } catch (error) {
      expect(error).toBeInstanceOf(Error)
      expect((error as Error).message).toContain('MONGODB_URI')
      expect((error as Error).message).not.toContain(invalidUri)
    }
  })

  it.each([
    'mongodb://db-a.example.test:27017,,db-b.example.test:27017/careerforge',
    'mongodb://db-a.example.test:invalid/careerforge',
    'mongodb://fictional_user:invalid%ZZ@db-a.example.test:27017/careerforge',
  ])('rejects malformed MongoDB URI %s', (uri) => {
    expect(() => parseEnvironment(withSyntheticAuth({ MONGODB_URI: uri }))).toThrow(
      'MONGODB_URI',
    )
  })

  it.each([
    'mongodb://fictional_user:<password>@db-a.example.test:27017/careerforge',
    'mongodb+srv://fictional_user:your_db_password@cluster.example.test/careerforge',
  ])('rejects unresolved MongoDB password placeholders safely', (uri) => {
    try {
      parseEnvironment(withSyntheticAuth({ MONGODB_URI: uri }))
      throw new Error('Expected unresolved password placeholder to be rejected')
    } catch (error) {
      expect(error).toBeInstanceOf(Error)
      expect((error as Error).message).toContain('MONGODB_URI')
      expect((error as Error).message).not.toContain(uri)
    }
  })
})
