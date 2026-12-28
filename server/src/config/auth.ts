import { z } from 'zod'

const runtimeEnvironments =
  ['development', 'test', 'production'] as const

const DEFAULT_SESSION_IDLE_TIMEOUT_MINUTES = 30
const DEFAULT_SESSION_ABSOLUTE_TIMEOUT_HOURS = 12
const MIN_SESSION_IDLE_TIMEOUT_MINUTES = 1
const MAX_SESSION_IDLE_TIMEOUT_MINUTES = 1_440
const MIN_SESSION_ABSOLUTE_TIMEOUT_HOURS = 1
const MAX_SESSION_ABSOLUTE_TIMEOUT_HOURS = 168
const MILLISECONDS_PER_SECOND = 1_000
const SECONDS_PER_MINUTE = 60
const MINUTES_PER_HOUR = 60
const MILLISECONDS_PER_MINUTE =
  MILLISECONDS_PER_SECOND * SECONDS_PER_MINUTE
const MILLISECONDS_PER_HOUR =
  MILLISECONDS_PER_MINUTE * MINUTES_PER_HOUR

const runtimeEnvironmentSchema = z.enum(runtimeEnvironments).default('development')
const sessionSecretSchema = z.string()
  .length(64)
  .regex(/^[0-9a-fA-F]+$/)
  .refine((secret) => !/^([0-9a-f])\1{63}$/i.test(secret))

function createTimeoutSchema(minimum: number, maximum: number) {
  return z.string()
    .min(1)
    .regex(/^[0-9]+$/)
    .refine((value) => value.trim() === value)
    .transform(Number)
    .refine(Number.isSafeInteger)
    .pipe(z.number().int().min(minimum).max(maximum))
}

const sessionIdleTimeoutSchema = createTimeoutSchema(
  MIN_SESSION_IDLE_TIMEOUT_MINUTES,
  MAX_SESSION_IDLE_TIMEOUT_MINUTES,
)
const sessionAbsoluteTimeoutSchema = createTimeoutSchema(
  MIN_SESSION_ABSOLUTE_TIMEOUT_HOURS,
  MAX_SESSION_ABSOLUTE_TIMEOUT_HOURS,
)

type AuthConfigField =
  | 'NODE_ENV'
  | 'SESSION_SECRET'
  | 'SESSION_IDLE_TIMEOUT_MINUTES'
  | 'SESSION_ABSOLUTE_TIMEOUT_HOURS'

const safeFieldMessages: Record<AuthConfigField, string> = {
  NODE_ENV: 'NODE_ENV must be development, test, or production',
  SESSION_SECRET:
    'SESSION_SECRET must contain 64 hexadecimal characters and must not be a repeated-character placeholder',
  SESSION_IDLE_TIMEOUT_MINUTES:
    'SESSION_IDLE_TIMEOUT_MINUTES must be an integer from 1 through 1440',
  SESSION_ABSOLUTE_TIMEOUT_HOURS:
    'SESSION_ABSOLUTE_TIMEOUT_HOURS must be an integer from 1 through 168',
}

export type AuthConfigInput = Readonly<{
  NODE_ENV?: unknown
  SESSION_SECRET?: unknown
  SESSION_IDLE_TIMEOUT_MINUTES?: unknown
  SESSION_ABSOLUTE_TIMEOUT_HOURS?: unknown
  [key: string]: unknown
}>

export type AuthSessionCookie = Readonly<{
  httpOnly: true
  secure: boolean
  sameSite: 'lax'
  path: '/'
}>

export class AuthConfigError extends Error {
  readonly code = 'INVALID_AUTH_CONFIG'

  constructor(message: string) {
    super(message)
    this.name = 'AuthConfigError'
  }
}

function parseField<Schema extends z.ZodType>(
  schema: Schema,
  value: unknown,
  field: AuthConfigField,
): z.output<Schema> {
  const result = schema.safeParse(value)
  if (!result.success) {
    throw new AuthConfigError(safeFieldMessages[field])
  }

  return result.data
}

export function parseAuthConfig(input: AuthConfigInput) {
  const environment = parseField(
    runtimeEnvironmentSchema,
    input.NODE_ENV,
    'NODE_ENV',
  )
  const sessionSecret = parseField(
    sessionSecretSchema,
    input.SESSION_SECRET,
    'SESSION_SECRET',
  )
  const sessionIdleTimeoutMinutes = input.SESSION_IDLE_TIMEOUT_MINUTES === undefined
    ? DEFAULT_SESSION_IDLE_TIMEOUT_MINUTES
    : parseField(
      sessionIdleTimeoutSchema,
      input.SESSION_IDLE_TIMEOUT_MINUTES,
      'SESSION_IDLE_TIMEOUT_MINUTES',
    )
  const sessionAbsoluteTimeoutHours =
    input.SESSION_ABSOLUTE_TIMEOUT_HOURS === undefined
      ? DEFAULT_SESSION_ABSOLUTE_TIMEOUT_HOURS
      : parseField(
        sessionAbsoluteTimeoutSchema,
        input.SESSION_ABSOLUTE_TIMEOUT_HOURS,
        'SESSION_ABSOLUTE_TIMEOUT_HOURS',
      )
  const sessionIdleTimeoutMs =
    sessionIdleTimeoutMinutes * MILLISECONDS_PER_MINUTE
  const sessionAbsoluteTimeoutMs =
    sessionAbsoluteTimeoutHours * MILLISECONDS_PER_HOUR

  if (sessionIdleTimeoutMs >= sessionAbsoluteTimeoutMs) {
    throw new AuthConfigError(
      'SESSION_IDLE_TIMEOUT_MINUTES must be less than SESSION_ABSOLUTE_TIMEOUT_HOURS',
    )
  }

  const sessionCookieName = environment === 'production'
    ? '__Host-careerforge.sid'
    : 'careerforge.sid'
  const sessionCookie: AuthSessionCookie = Object.freeze({
    httpOnly: true,
    secure: environment === 'production',
    sameSite: 'lax',
    path: '/',
  })

  const config = {
    environment,
    sessionSecret,
    sessionIdleTimeoutMinutes,
    sessionAbsoluteTimeoutHours,
    sessionIdleTimeoutMs,
    sessionAbsoluteTimeoutMs,
    sessionCookieName,
    sessionCookie,
  }

  // Avoid accidental serialization of the session secret.
  Object.defineProperty(config, 'sessionSecret', {
    value: sessionSecret,
    enumerable: false,
    writable: false,
    configurable: false,
  })

  return Object.freeze(config)
}

export type AuthConfig = ReturnType<typeof parseAuthConfig>
