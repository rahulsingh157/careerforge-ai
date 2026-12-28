import { describe, expect, it } from 'vitest'
import { createLogger } from '../../src/config/logger.js'
import { parseAuthConfig } from '../../src/config/auth.js'
import { parseEnvironment } from '../../src/config/env.js'

const sentinel = 'synthetic-sensitive-sentinel'
const syntheticSessionSecret = 'abcdef0123456789'.repeat(4)
const safeMetadata = {
  requestId: 'request-123',
  event: 'authentication_test',
  statusCode: 401,
  durationMs: 12,
  method: 'POST',
  errorCode: 'INVALID_CREDENTIALS',
  environment: 'test',
}

const existingSensitiveFields = [
  'authorization',
  'cookie',
  'set-cookie',
  'password',
  'token',
  'accessToken',
  'refreshToken',
  'apiKey',
  'mongoUri',
  'mongodbUri',
]

const authenticationSensitiveFields = [
  'passwordHash',
  'currentPassword',
  'newPassword',
  'confirmPassword',
  'sessionSecret',
  'SESSION_SECRET',
  'sessionId',
  'sessionID',
  'csrfToken',
  'resetToken',
  'passwordResetToken',
  'verificationToken',
  'emailVerificationToken',
  'tokenHash',
  'resetTokenHash',
  'verificationTokenHash',
  'MONGODB_URI',
  'Authorization',
  'Cookie',
  'Set-Cookie',
  'x-csrf-token',
  'X-CSRF-Token',
]

type LogLevel = 'info' | 'warn' | 'error'

function createCapture() {
  const lines: string[] = []
  const logger = createLogger({
    level: 'trace',
    enabled: true,
    destination: {
      write(line: string) {
        lines.push(line)
      },
    },
  })

  return { logger, lines }
}

function writeLog(
  logger: ReturnType<typeof createLogger>,
  level: LogLevel,
  fields: Record<string, unknown>,
): void {
  switch (level) {
    case 'info':
      logger.info(fields, 'Synthetic logger test')
      return
    case 'warn':
      logger.warn(fields, 'Synthetic logger test')
      return
    case 'error':
      logger.error(fields, 'Synthetic logger test')
  }
}

function expectRedactedLog(
  fields: Record<string, unknown>,
  sensitiveValues: readonly string[] = [sentinel],
  level: LogLevel = 'info',
): string {
  const { logger, lines } = createCapture()
  writeLog(logger, level, { ...safeMetadata, ...fields })

  expect(lines).toHaveLength(1)
  const serialized = lines[0]
  if (serialized === undefined) {
    throw new Error('Expected the enabled logger to emit one record')
  }

  expect(serialized).toContain('[REDACTED]')
  for (const sensitiveValue of sensitiveValues) {
    expect(serialized).not.toContain(sensitiveValue)
  }

  const entry = JSON.parse(serialized) as Record<string, unknown>
  for (const [key, value] of Object.entries(safeMetadata)) {
    expect(entry[key]).toBe(value)
  }

  return serialized
}

describe('Pino sensitive-field redaction', () => {
  it.each(existingSensitiveFields)(
    'preserves existing root redaction for %s',
    (field) => {
      expectRedactedLog({ [field]: sentinel })
    },
  )

  it.each(authenticationSensitiveFields)(
    'redacts authentication field %s',
    (field) => {
      expectRedactedLog({ [field]: sentinel })
    },
  )

  it.each([
    ['passwordHash', { user: { passwordHash: sentinel } }],
    ['sessionSecret one level deep', { auth: { sessionSecret: sentinel } }],
    ['sessionID one level deep', { session: { sessionID: sentinel } }],
    ['hyphenated csrf header one level deep', {
      headers: { 'x-csrf-token': sentinel },
    }],
  ])('redacts %s one object level deep', (_description, fields) => {
    expectRedactedLog(fields)
  })

  it.each([
    ['config.auth.sessionSecret', {
      config: { auth: { sessionSecret: sentinel } },
    }],
    ['env.auth.sessionSecret', {
      env: { auth: { sessionSecret: sentinel } },
    }],
    ['env.SESSION_SECRET', {
      env: { SESSION_SECRET: sentinel },
    }],
    ['env.MONGODB_URI', {
      env: { MONGODB_URI: sentinel },
    }],
    ['req.headers.authorization', {
      req: { headers: { authorization: sentinel } },
    }],
    ['req.headers.Authorization', {
      req: { headers: { Authorization: sentinel } },
    }],
    ['req.headers.cookie', {
      req: { headers: { cookie: sentinel } },
    }],
    ['req.headers.Cookie', {
      req: { headers: { Cookie: sentinel } },
    }],
    ['req.headers.x-csrf-token', {
      req: { headers: { 'x-csrf-token': sentinel } },
    }],
    ['req.headers.X-CSRF-Token', {
      req: { headers: { 'X-CSRF-Token': sentinel } },
    }],
    ['res.headers.set-cookie array', {
      res: { headers: { 'set-cookie': [`session=${sentinel}`, 'theme=dark'] } },
    }],
    ['res.headers.Set-Cookie array', {
      res: { headers: { 'Set-Cookie': [`session=${sentinel}`, 'theme=dark'] } },
    }],
  ])('redacts known nested path %s', (_description, fields) => {
    expectRedactedLog(fields)
  })

  it.each(['info', 'warn', 'error'] as const)(
    'redacts credentials at the %s level',
    (level) => {
      expectRedactedLog({ sessionSecret: sentinel }, [sentinel], level)
    },
  )

  it('does not mutate the structured input while redacting the output', () => {
    const { logger, lines } = createCapture()
    const fields = {
      ...safeMetadata,
      sessionSecret: sentinel,
      nested: {
        passwordHash: sentinel,
        publicLabel: 'safe',
      },
    }
    const original = JSON.parse(JSON.stringify(fields)) as typeof fields

    logger.info(fields, 'Synthetic input integrity test')

    expect(lines).toHaveLength(1)
    expect(lines[0]).not.toContain(sentinel)
    expect(fields).toEqual(original)
  })

  it('redacts a synthetic MongoDB URI from parsed environment logs', () => {
    const mongoUri =
      'mongodb://synthetic-user:synthetic-password@db.example.test:27017/careerforge'
    const environment = parseEnvironment({
      NODE_ENV: 'test',
      SESSION_SECRET: syntheticSessionSecret,
      MONGODB_URI: mongoUri,
    })

    expectRedactedLog(
      { environmentConfig: environment },
      [mongoUri, 'synthetic-password', syntheticSessionSecret],
    )
  })

  it('does not serialize a parsed auth config session secret', () => {
    const authConfig = parseAuthConfig({
      NODE_ENV: 'test',
      SESSION_SECRET: syntheticSessionSecret,
    })
    const { logger, lines } = createCapture()

    logger.info(
      { ...safeMetadata, authConfig },
      'Synthetic auth config logging test',
    )

    expect(lines).toHaveLength(1)
    const serialized = lines[0]
    if (serialized === undefined) {
      throw new Error('Expected the enabled logger to emit one record')
    }

    expect(serialized).not.toContain(syntheticSessionSecret)
    expect(serialized).not.toContain('sessionSecret')
  })

  it('redacts a session secret explicitly copied to an enumerable property', () => {
    const authConfig = parseAuthConfig({
      NODE_ENV: 'test',
      SESSION_SECRET: syntheticSessionSecret,
    })
    const { sessionSecret, ...publicConfig } = authConfig
    const copiedConfig = { ...publicConfig, sessionSecret }

    expectRedactedLog({ authConfig: copiedConfig }, [syntheticSessionSecret])
  })
})
