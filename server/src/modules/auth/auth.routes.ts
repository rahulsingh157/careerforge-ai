import { Router, type RequestHandler } from 'express'
import type { Store } from 'express-session'
import type { AuthConfig } from '../../config/auth.js'
import { env } from '../../config/env.js'
import { AppError } from '../../utils/AppError.js'
import type { ErrorResponse } from '../../types/http.js'
import {
  initializeAnonymousSession,
  persistSession,
  createSessionLifetimeMiddleware,
  createSessionMiddleware,
  sessionStoreErrorHandler,
} from './session.js'
import { createAuthenticationRateLimiters } from './rateLimiters.js'
import { requestHasAllowedBootstrapOrigin } from './csrf.js'

export type AuthRouteOptions = Readonly<{
  authConfig: AuthConfig
  sessionStore: Store
  allowedOrigin: string
}>

const NO_STORE_CACHE_CONTROL = 'no-store'
const SESSION_UNAVAILABLE_BODY: ErrorResponse = {
  success: false,
  error: {
    code: 'AUTH_SESSION_UNAVAILABLE',
    message: 'Authentication session service unavailable',
  },
}

function createBootstrapOriginMiddleware(
  allowedOrigin: string,
): RequestHandler {
  return (request, _response, next) => {
    if (requestHasAllowedBootstrapOrigin(request, allowedOrigin)) {
      next()
      return
    }

    next(new AppError('Request origin is invalid', 403, 'CSRF_ORIGIN_INVALID'))
  }
}

function createCsrfBootstrapHandler(
  options?: AuthRouteOptions,
): RequestHandler {
  return (request, response, next) => {
    if (options === undefined) {
      response.status(503).json(SESSION_UNAVAILABLE_BODY)
      return
    }

    const csrfToken = initializeAnonymousSession(
      request,
      options.authConfig,
    )
    void persistSession(request)
      .then(() => {
        response.status(200).json({
          success: true,
          data: { csrfToken },
        })
      })
      .catch(next)
  }
}

export function createAuthRouter(
  options?: AuthRouteOptions,
): Router {
  const router = Router()
  const limiters = createAuthenticationRateLimiters()
  const allowedOrigin = options?.allowedOrigin ?? env.CORS_ORIGIN

  router.use('/csrf', (_request, response, next) => {
    response.set('Cache-Control', NO_STORE_CACHE_CONTROL)
    next()
  })
  router.use('/csrf', limiters.csrfSession)

  if (options === undefined) {
    router.get(
      '/csrf',
      createBootstrapOriginMiddleware(allowedOrigin),
      createCsrfBootstrapHandler(),
    )
    return router
  }

  router.get(
    '/csrf',
    createBootstrapOriginMiddleware(allowedOrigin),
    createSessionMiddleware(options.authConfig, options.sessionStore),
    createSessionLifetimeMiddleware(options.authConfig),
    createCsrfBootstrapHandler(options),
  )
  router.use(sessionStoreErrorHandler)
  return router
}
