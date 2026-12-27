import { randomUUID } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Logger } from 'pino'
import { pinoHttp } from 'pino-http'
import { logger as applicationLogger } from '../config/logger.js'

function safePathname(request: IncomingMessage): string {
  try {
    return new URL(request.url ?? '/', 'http://localhost').pathname
  } catch {
    return '/'
  }
}

const requestPathnames = new WeakMap<IncomingMessage, string>()

export function createRequestLogger(requestLogger: Logger = applicationLogger) {
  return pinoHttp({
    logger: requestLogger,
    genReqId: (_request, response) => {
      const requestId = randomUUID()
      response.setHeader('X-Request-ID', requestId)
      return requestId
    },
    customAttributeKeys: {
      reqId: 'requestId',
      responseTime: 'durationMs',
    },
    serializers: {
      req: () => ({}),
      res: () => ({}),
    },
    customProps: (request) => {
      if (!requestPathnames.has(request)) {
        requestPathnames.set(request, safePathname(request))
      }

      return {
        requestId: String(request.id),
        method: request.method ?? 'UNKNOWN',
        pathname: requestPathnames.get(request) ?? '/',
      }
    },
    customSuccessObject: (_request, response, value) => ({
      statusCode: response.statusCode,
      durationMs: typeof value.durationMs === 'number' ? value.durationMs : 0,
    }),
    customErrorObject: (_request, response, _error, value) => ({
      statusCode: response.statusCode,
      durationMs: typeof value.durationMs === 'number' ? value.durationMs : 0,
    }),
    customSuccessMessage: () => 'Request completed',
    customErrorMessage: () => 'Request failed',
  })
}

export const requestLogger = createRequestLogger()
