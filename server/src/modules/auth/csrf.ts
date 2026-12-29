import { timingSafeEqual } from 'node:crypto'
import type { RequestHandler } from 'express'
import { AppError } from '../../utils/AppError.js'

export const CSRF_HEADER_NAME = 'X-CSRF-Token'

const CSRF_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/u
const INVALID_CSRF_CODE = 'CSRF_TOKEN_INVALID'
const INVALID_CSRF_MESSAGE = 'CSRF token is invalid'

export function isCsrfToken(value: unknown): value is string {
  return typeof value === 'string' && CSRF_TOKEN_PATTERN.test(value)
}

function refererHasAllowedOrigin(
  request: Parameters<RequestHandler>[0],
  allowedOrigin: string,
): boolean {
  const referer = request.get('Referer')
  if (referer === undefined) {
    return false
  }

  try {
    return new URL(referer).origin === allowedOrigin
  } catch {
    return false
  }
}

export function requestHasAllowedOrigin(
  request: Parameters<RequestHandler>[0],
  allowedOrigin: string,
): boolean {
  const origin = request.get('Origin')
  if (origin !== undefined) {
    return origin === allowedOrigin
  }

  return refererHasAllowedOrigin(request, allowedOrigin)
}

export function requestHasAllowedBootstrapOrigin(
  request: Parameters<RequestHandler>[0],
  allowedOrigin: string,
): boolean {
  if (request.get('Origin') === undefined &&
      request.get('Referer') === undefined) {
    return true
  }

  return requestHasAllowedOrigin(request, allowedOrigin)
}

export function createCsrfProtection(
  allowedOrigin: string,
): RequestHandler {
  return (request, _response, next) => {
    const expectedToken = request.session?.csrfToken
    const providedToken = request.get(CSRF_HEADER_NAME)

    if (
      !requestHasAllowedOrigin(request, allowedOrigin) ||
      !isCsrfToken(expectedToken) ||
      !isCsrfToken(providedToken)
    ) {
      next(new AppError(INVALID_CSRF_MESSAGE, 403, INVALID_CSRF_CODE))
      return
    }

    const expectedBytes = Buffer.from(expectedToken, 'ascii')
    const providedBytes = Buffer.from(providedToken, 'ascii')
    if (!timingSafeEqual(expectedBytes, providedBytes)) {
      next(new AppError(INVALID_CSRF_MESSAGE, 403, INVALID_CSRF_CODE))
      return
    }

    next()
  }
}
