import { reportInput } from './reports.js'
import { Router, type Request, type Response, type RequestHandler } from 'express'
import type { Store } from 'express-session'
import { rateLimit } from 'express-rate-limit'
import { answerInput, generateReview, reviewInput } from './localReview.js'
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
  pilot = false,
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

  const reportLimit = rateLimit({
    windowMs: 60_000, limit: 60, standardHeaders: 'draft-8', legacyHeaders: false,
    handler: (_req, res) => fail(res, 429, 'REPORT_BUSY', 'Try again later'),
  })
  const reports: RequestHandler = async (req, res) => {
    if (!accounts?.reports || (config.environment === 'production' && !pilot)) return unavailable(res)
    const principal = principalOf(req)
    if (!principal) return unauthorized(res)
    try {
      if (!await accounts.current(principal)) return unauthorized(res)
      const owner = principal.userId
      if (req.method === 'POST') {
        const input = reportInput.safeParse(req.body)
        if (!input.success) return fail(res, 400, 'INVALID_REPORT', 'Check report content')
        if (!await accounts.reports.save(owner, input.data)) {
          return fail(res, 409, 'REPORT_LIMIT', 'Delete a report to make room')
        }
        res.status(201).json({ success: true })
      } else if (req.method === 'DELETE') {
        const id = z.uuid().safeParse(req.params.id)
        if (!id.success || !await accounts.reports.remove(owner, id.data)) {
          return fail(res, 404, 'REPORT_MISSING', 'Report unavailable')
        }
        res.status(204).end()
      } else {
        res.json({ success: true, data: await accounts.reports.list(owner) })
      }
    } catch {
      unavailable(res)
    }
  }
  router.get('/reports', noStore, reportLimit, session, lifetime, reports)
  router.post('/reports', noStore, reportLimit, session, lifetime, csrf, reports)
  router.delete('/reports/:id', noStore, reportLimit, session, lifetime, csrf, reports)

  const reviewLimit = rateLimit({
    windowMs: 60_000, limit: 5, standardHeaders: 'draft-8', legacyHeaders: false,
    ipv6Subnet: 56,
    handler: (_req, res) => fail(res, 429, 'REVIEW_BUSY', 'Try again later'),
  })
  let reviewing = false
  const handleReview = (interview: boolean): RequestHandler => async (req, res) => {
    if (!accounts || (config.environment === 'production' && !pilot)) return unavailable(res)
    const principal = principalOf(req)
    if (!principal) return unauthorized(res)
    const parsed = interview ? answerInput.safeParse(req.body) : reviewInput.safeParse(req.body)
    if (!parsed.success) return fail(res, 400, 'INVALID_REVIEW', 'Check the text lengths')
    if (!process.env.CAREERFORGE_GEMINI_KEY?.trim()) {
      return fail(res, 503, 'REVIEW_DISABLED', 'Cloud review is disabled')
    }
    const controller = new AbortController()
    const cancel = () => controller.abort()
    try {
      if (!await accounts.current(principal)) return unauthorized(res)
      if (reviewing) return fail(res, 429, 'REVIEW_BUSY', 'Try again later')
      if (res.destroyed) return
      reviewing = true
      res.once('close', cancel)
      const timer = setTimeout(cancel, 120_000)
      try {
        const review = await generateReview(parsed.data, controller.signal)
        if (res.destroyed) return
        if (!await accounts.current(principal)) return unauthorized(res)
        res.status(200).json({ success: true, data: review })
      } finally {
        clearTimeout(timer)
        res.off('close', cancel)
        reviewing = false
      }
    } catch {
      if (!res.destroyed) fail(res, 503, 'REVIEW_UNAVAILABLE', 'Cloud review unavailable')
    }
  }
  router.post('/resume-review', noStore, reviewLimit, session, lifetime, csrf, handleReview(false))
  router.post('/interview-feedback', noStore, reviewLimit, session, lifetime, csrf, handleReview(true))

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
