import type { ErrorRequestHandler } from 'express'
import type { ErrorResponse } from '../types/http.js'
import { AppError } from '../utils/AppError.js'

function getErrorProperty(error: unknown, property: 'status' | 'type'): unknown {
  if (typeof error !== 'object' || error === null) {
    return undefined
  }

  return (error as Record<string, unknown>)[property]
}

export const errorHandler: ErrorRequestHandler = (error: unknown, request, response, next) => {
  if (response.headersSent) {
    next(error)
    return
  }

  let statusCode = 500
  let code = 'INTERNAL_SERVER_ERROR'
  let message = 'Internal server error'
  let details: ErrorResponse['error']['details']

  if (error instanceof AppError) {
    statusCode = error.statusCode
    code = error.code
    message = error.message
    details = error.details
  } else if (getErrorProperty(error, 'type') === 'entity.parse.failed') {
    statusCode = 400
    code = 'MALFORMED_JSON'
    message = 'Malformed JSON request body'
  } else if (
    getErrorProperty(error, 'type') === 'entity.too.large' ||
    getErrorProperty(error, 'status') === 413
  ) {
    statusCode = 413
    code = 'PAYLOAD_TOO_LARGE'
    message = 'Request body exceeds the size limit'
  } else if (getErrorProperty(error, 'status') === 400) {
    statusCode = 400
    code = 'BAD_REQUEST'
    message = 'Bad request'
  }

  if (statusCode === 500) {
    request.log?.error(
      {
        event: 'unexpected_error',
        code,
        statusCode,
      },
      'Unexpected server error',
    )
  }

  const body: ErrorResponse = {
    success: false,
    error: {
      code,
      message,
      ...(details ? { details } : {}),
    },
  }

  response.status(statusCode).json(body)
}
