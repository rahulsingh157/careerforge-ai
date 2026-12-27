import pino, { type DestinationStream, type Logger } from 'pino'
import { env } from './env.js'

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
      paths: [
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
        '*.authorization',
        '*.cookie',
        '*.set-cookie',
        '*.password',
        '*.token',
        '*.accessToken',
        '*.refreshToken',
        '*.apiKey',
        '*.mongoUri',
        '*.mongodbUri',
      ],
      censor: '[REDACTED]',
    },
  }, destination)
}

export const logger = createLogger()
