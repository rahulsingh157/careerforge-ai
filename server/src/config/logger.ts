import pino, { type DestinationStream, type Logger } from 'pino'
import { env } from './env.js'

const sensitiveFields = [
  'authorization',
  'Authorization',
  'cookie',
  'Cookie',
  'set-cookie',
  'Set-Cookie',
  'password',
  'passwordHash',
  'currentPassword',
  'newPassword',
  'confirmPassword',
  'token',
  'accessToken',
  'refreshToken',
  'apiKey',
  'mongoUri',
  'mongodbUri',
  'MONGODB_URI',
  'sessionSecret',
  'SESSION_SECRET',
  'sessionId',
  'sessionID',
  'csrfToken',
  'x-csrf-token',
  'X-CSRF-Token',
  'resetToken',
  'passwordResetToken',
  'verificationToken',
  'emailVerificationToken',
  'tokenHash',
  'resetTokenHash',
  'verificationTokenHash',
] as const

const nestedAuthPaths = ['auth', 'config.auth', 'env.auth'] as const

function appendPath(parent: string, field: string): string {
  const property = /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(field)
    ? field
    : `[${JSON.stringify(field)}]`

  if (!parent) {
    return property
  }

  return property.startsWith('[')
    ? `${parent}${property}`
    : `${parent}.${property}`
}

const sensitiveRedactionPaths = [
  ...sensitiveFields.map((field) => appendPath('', field)),
  ...sensitiveFields.map((field) => appendPath('*', field)),
  ...nestedAuthPaths.flatMap((prefix) =>
    sensitiveFields.map((field) => appendPath(prefix, field)),
  ),
  ...[
    'authorization',
    'Authorization',
    'cookie',
    'Cookie',
    'set-cookie',
    'Set-Cookie',
    'x-csrf-token',
    'X-CSRF-Token',
  ].flatMap((field) => [
    appendPath('req.headers', field),
    appendPath('res.headers', field),
  ]),
]

export type LoggerOptions = {
  level?: typeof env.LOG_LEVEL
  destination?: DestinationStream
  enabled?: boolean
}

export function createLogger(options: LoggerOptions = {}): Logger {
  const destination = options.destination
  const level = options.level ?? env.LOG_LEVEL

  return pino({
    level,
    enabled: options.enabled ?? env.NODE_ENV !== 'test',
    timestamp: pino.stdTimeFunctions.isoTime,
    redact: {
      paths: sensitiveRedactionPaths,
      censor: '[REDACTED]',
    },
  }, destination)
}

export const logger = createLogger()
