import dotenv from 'dotenv'
import { fileURLToPath } from 'node:url'
import { z } from 'zod'

const environmentFile = fileURLToPath(new URL('../../.env', import.meta.url))
dotenv.config({ path: environmentFile, quiet: true })

const environmentSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65_535).default(5000),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  CORS_ORIGIN: z.string().trim().optional(),
  LOG_LEVEL: z.enum(['trace', 'debug', 'info', 'warn', 'error', 'fatal', 'silent']).default('info'),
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

export function parseEnvironment(input: EnvironmentInput): Readonly<Environment> {
  const parsedEnvironment = environmentSchema.safeParse(input)

  if (!parsedEnvironment.success) {
    const validationDetails = parsedEnvironment.error.issues
      .map((issue) => {
        const variableName = issue.path[0] ?? 'environment'
        return `${String(variableName)}: ${issue.message}`
      })
      .join('; ')

    throw new Error(`Invalid environment configuration: ${validationDetails}`)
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

  return Object.freeze({
    PORT: parsedEnvironment.data.PORT,
    NODE_ENV: parsedEnvironment.data.NODE_ENV,
    CORS_ORIGIN: corsOrigin,
    LOG_LEVEL: parsedEnvironment.data.LOG_LEVEL,
  })
}

export type Environment = {
  readonly PORT: number
  readonly NODE_ENV: 'development' | 'test' | 'production'
  readonly CORS_ORIGIN: string
  readonly LOG_LEVEL: 'trace' | 'debug' | 'info' | 'warn' | 'error' | 'fatal' | 'silent'
}

export const env = parseEnvironment(process.env)
