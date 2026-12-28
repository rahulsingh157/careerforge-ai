import dotenv from 'dotenv'
import { ConnectionString } from 'mongodb-connection-string-url'
import { isIP } from 'node:net'
import { fileURLToPath } from 'node:url'
import { z } from 'zod'
import {
  AuthConfigError,
  parseAuthConfig,
  type AuthConfig,
} from './auth.js'

const environmentFile = fileURLToPath(new URL('../../.env', import.meta.url))
dotenv.config({ path: environmentFile, quiet: true })

function isValidPort(port: string): boolean {
  if (!/^\d+$/.test(port)) {
    return false
  }

  const numericPort = Number(port)
  return Number.isInteger(numericPort) && numericPort >= 1 && numericPort <= 65_535
}

function isValidMongoHost(host: string): boolean {
  if (!host) {
    return false
  }

  let hostname = host
  const ipv6Match = /^\[([^\]]+)\](?::(\d+))?$/.exec(host)

  if (ipv6Match) {
    return isIP(ipv6Match[1] ?? '') === 6 &&
      (ipv6Match[2] === undefined || isValidPort(ipv6Match[2]))
  }

  if (host.startsWith('[') || host.includes(']')) {
    return false
  }

  const colonIndex = host.lastIndexOf(':')
  if (colonIndex !== -1) {
    if (host.indexOf(':') !== colonIndex) {
      return false
    }

    hostname = host.slice(0, colonIndex)
    if (!isValidPort(host.slice(colonIndex + 1))) {
      return false
    }
  }

  if (hostname.length > 253 || hostname.includes('..')) {
    return false
  }

  if (/^[\d.]+$/.test(hostname)) {
    return isIP(hostname) === 4
  }

  return hostname.split('.').every((label) =>
    label.length > 0 &&
    label.length <= 63 &&
    /^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?$/.test(label),
  )
}

function isValidMongoUri(uri: string): boolean {
  try {
    const parsedUri = new ConnectionString(uri)
    const password = decodeURIComponent(parsedUri.password)
    const hasUnresolvedPasswordPlaceholder =
      /^<[^>]+>$/.test(password) ||
      /^(?:\$\{[^}]+\}|password|(?:your|change|replace|enter)[_-]?(?:db[_-]?)?password|changeme|replace_me)$/i.test(password)
    const hasValidHosts =
      parsedUri.hosts.length > 0 &&
      parsedUri.hosts.every(isValidMongoHost)

    if (parsedUri.pathname.length > 1) {
      decodeURIComponent(parsedUri.pathname.slice(1))
    }

    return !hasUnresolvedPasswordPlaceholder &&
      hasValidHosts &&
      parsedUri.hash.length === 0
  } catch {
    return false
  }
}

const environmentSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65_535).default(5000),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  CORS_ORIGIN: z.string().trim().optional(),
  LOG_LEVEL: z.enum(['trace', 'debug', 'info', 'warn', 'error', 'fatal', 'silent']).default('info'),
  MONGODB_URI: z.string().trim().min(1).optional().refine(
    (uri) => uri === undefined || isValidMongoUri(uri),
    {
      message: 'must be a valid MongoDB connection string without unresolved password placeholders',
    },
  ),
}).superRefine((environment, context) => {
  if (environment.NODE_ENV === 'production' && !environment.CORS_ORIGIN) {
    context.addIssue({
      code: 'custom',
      path: ['CORS_ORIGIN'],
      message: 'CORS_ORIGIN is required in production',
    })
  }

  if (!environment.CORS_ORIGIN) {
    return
  }

  if (environment.CORS_ORIGIN === '*') {
    context.addIssue({
      code: 'custom',
      path: ['CORS_ORIGIN'],
      message: environment.NODE_ENV === 'production'
        ? 'CORS_ORIGIN must not be a wildcard in production'
        : 'CORS_ORIGIN must be an HTTP or HTTPS origin',
    })
    return
  }

  try {
    const origin = new URL(environment.CORS_ORIGIN)
    const isHttpOrigin =
      (origin.protocol === 'http:' || origin.protocol === 'https:') &&
      origin.origin === environment.CORS_ORIGIN

    if (!isHttpOrigin) {
      context.addIssue({
        code: 'custom',
        path: ['CORS_ORIGIN'],
        message: 'CORS_ORIGIN must be an HTTP or HTTPS origin',
      })
    }
  } catch {
    context.addIssue({
      code: 'custom',
      path: ['CORS_ORIGIN'],
      message: 'CORS_ORIGIN must be an HTTP or HTTPS origin',
    })
  }
})

export type EnvironmentInput = Record<string, string | undefined>

export type EnvironmentOptions = {
  requireMongoUri?: boolean
  validateMongoUri?: boolean
}

export function parseEnvironment(
  input: EnvironmentInput,
  options: EnvironmentOptions = {},
): Readonly<Environment> {
  const validationInput = options.validateMongoUri === false
    ? Object.fromEntries(
        Object.entries(input).filter(([key]) => key !== 'MONGODB_URI'),
      )
    : input
  const parsedEnvironment = environmentSchema.safeParse(validationInput)

  if (!parsedEnvironment.success) {
    const validationDetails = parsedEnvironment.error.issues
      .map((issue) => {
        const variableName = issue.path[0] ?? 'environment'
        return `${String(variableName)}: ${issue.message}`
      })
      .join('; ')

    throw new Error(`Invalid environment configuration: ${validationDetails}`)
  }

  if (options.requireMongoUri && !parsedEnvironment.data.MONGODB_URI) {
    throw new Error('Invalid environment configuration: MONGODB_URI is required')
  }

  let auth: AuthConfig
  try {
    auth = parseAuthConfig({
      NODE_ENV: parsedEnvironment.data.NODE_ENV,
      SESSION_SECRET: input.SESSION_SECRET,
      SESSION_IDLE_TIMEOUT_MINUTES: input.SESSION_IDLE_TIMEOUT_MINUTES,
      SESSION_ABSOLUTE_TIMEOUT_HOURS: input.SESSION_ABSOLUTE_TIMEOUT_HOURS,
    })
  } catch (error) {
    if (error instanceof AuthConfigError) {
      throw new Error(`Invalid environment configuration: ${error.message}`)
    }

    throw new Error('Invalid environment configuration')
  }

  const corsOrigin =
    parsedEnvironment.data.CORS_ORIGIN ??
    (parsedEnvironment.data.NODE_ENV === 'development' ||
     parsedEnvironment.data.NODE_ENV === 'test'
      ? 'http://localhost:5173'
      : undefined)

  if (!corsOrigin) {
    throw new Error('Invalid environment configuration: CORS_ORIGIN is required')
  }

  const environment = {
    PORT: parsedEnvironment.data.PORT,
    NODE_ENV: parsedEnvironment.data.NODE_ENV,
    CORS_ORIGIN: corsOrigin,
    LOG_LEVEL: parsedEnvironment.data.LOG_LEVEL,
    auth,
    ...(parsedEnvironment.data.MONGODB_URI
      ? { MONGODB_URI: parsedEnvironment.data.MONGODB_URI }
      : {}),
  }

  return Object.freeze(environment)
}

export type Environment = {
  readonly PORT: number
  readonly NODE_ENV: 'development' | 'test' | 'production'
  readonly CORS_ORIGIN: string
  readonly LOG_LEVEL: 'trace' | 'debug' | 'info' | 'warn' | 'error' | 'fatal' | 'silent'
  readonly MONGODB_URI?: string
  readonly auth: AuthConfig
}

export const env = parseEnvironment(process.env, { validateMongoUri: false })
