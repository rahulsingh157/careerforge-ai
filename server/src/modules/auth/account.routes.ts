import { Router, type Request, type Response, type RequestHandler } from 'express'
import type { Store } from 'express-session'
import { z } from 'zod'
import type { AuthConfig } from '../../config/auth.js'
import type { AccountService } from './account.js'
import { createCsrfProtection } from './csrf.js'
import { createAuthenticationRateLimiters } from './rateLimiters.js'
import {
  createSessionMiddleware, createSessionLifetimeMiddleware, clearSessionCookie,
  destroySession, regenerateAuthenticatedSession, persistSession, sessionStoreErrorHandler,
} from './session.js'

const credentials = z.strictObject({
  email: z.string().min(1).max(1_024),
  password: z.string().min(1).max(1_024),
})

function fail(res: Response, status: number, code: string, message: string) {
  res.status(status).json({ success: false, error: { code, message } })
}
function unavailable(res: Response) {
  fail(res, 503, 'AUTH_UNAVAILABLE', 'Authentication unavailable')
}
function unauthorized(res: Response) {
  fail(res, 401, 'UNAUTHORIZED', 'Authentication required')
}
function principalOf(req: Request) {
  const { userId, authVersion } = req.session
  if (typeof userId !== 'string' || !/^[0-9a-f]{24}$/u.test(userId) ||
      typeof authVersion !== 'number' || !Number.isSafeInteger(authVersion) || authVersion < 0) {
    return null
  }
  return { userId, authVersion }
}

export function createAccountRouter(
  config: AuthConfig, store: Store, origin: string, accounts?: AccountService,
) {
  const router = Router()
  const session = createSessionMiddleware(config, store)
  const lifetime = createSessionLifetimeMiddleware(config)
  const csrf = createCsrfProtection(origin)
  const limits = createAuthenticationRateLimiters()
  const noStore: RequestHandler = (_req, res, next) => {
    res.set('Cache-Control', 'no-store')
    next()
  }
  async function discard(req: Request, res: Response) {
    clearSessionCookie(res, config)
    if (req.session) await destroySession(req)
  }

  router.post('/login', noStore, limits.login, session, lifetime, csrf, async (req, res) => {
    const data = credentials.safeParse(req.body)
    if (!data.success) return fail(res, 400, 'INVALID_INPUT', 'Invalid login input')
    if (!accounts) return unavailable(res)
    try {
      const result = await accounts.login(data.data.email, data.data.password)
      if (result === 'busy') return fail(res, 429, 'RATE_LIMITED', 'Try again later')
      if (!result) return fail(res, 401, 'INVALID_CREDENTIALS', 'Invalid email or password')
      try {
        const csrfToken = await regenerateAuthenticatedSession(req, config, result.principal)
        await persistSession(req)
        res.status(200).json({ success: true, data: { user: result.user, csrfToken } })
      } catch {
        if (req.session) await destroySession(req)
        unavailable(res)
      }
    } catch {
      unavailable(res)
    }
  })

  router.get('/me', noStore, session, lifetime, async (req, res) => {
    if (!accounts || !req.session) return unavailable(res)
    const principal = principalOf(req)
    if (!principal) return unauthorized(res)
    try {
      const user = await accounts.current(principal)
      if (!user) {
        await discard(req, res)
        return unauthorized(res)
      }
      res.status(200).json({ success: true, data: { user } })
    } catch {
      unavailable(res)
    }
  })

  function logout(all: boolean): RequestHandler {
    return async (req, res) => {
      const principal = principalOf(req)
      if (!principal) return unauthorized(res)
      try {
        if (all) {
          if (!accounts) return unavailable(res)
          if (!await accounts.revokeAll(principal)) {
            await discard(req, res)
            return unauthorized(res)
          }
        }
        await discard(req, res)
        res.status(204).end()
      } catch {
        unavailable(res)
      }
    }
  }
  router.post('/logout', noStore, session, lifetime, csrf, logout(false))
  router.post('/logout-all', noStore, session, lifetime, csrf, logout(true))
  router.use(sessionStoreErrorHandler)
  return router
}
