import { Router, type RequestHandler } from 'express'
import type { Store } from 'express-session'
import { rateLimit } from 'express-rate-limit'
import type { ActivationHandler } from './activation.js'
import { z } from 'zod'
import type { AuthConfig } from '../../config/auth.js'
import { EmailNormalizationError, normalizeEmail } from '../users/user.normalization.js'
import { createCsrfProtection } from './csrf.js'
import type { EnrollmentAction, EnrollmentHandler } from './enrollment.js'
import { createAuthenticationRateLimiters } from './rateLimiters.js'
import {
  createSessionLifetimeMiddleware,
  createSessionMiddleware,
  sessionStoreErrorHandler,
} from './session.js'

const payload = z.strictObject({ email: z.string().max(1_024) })

export function createEnrollmentRouter(
  config: AuthConfig,
  store: Store,
  origin: string,
  enroll?: EnrollmentHandler,
  activate?: ActivationHandler,
): Router {
  const router = Router()
  const limits = createAuthenticationRateLimiters()
  const session = createSessionMiddleware(config, store)
  const lifetime = createSessionLifetimeMiddleware(config)
  const csrf = createCsrfProtection(origin)
  const noStore: RequestHandler = (_req, res, next) => {
    res.set('Cache-Control', 'no-store')
    next()
  }
  const handle = (action: EnrollmentAction): RequestHandler => async (req, res) => {
    const unavailable = () => res.status(503).json({
      success: false,
      error: { code: 'ENROLLMENT_UNAVAILABLE', message: 'Enrollment is unavailable' },
    })
    const invalid = () => res.status(400).json({
      success: false,
      error: { code: 'INVALID_ENROLLMENT_INPUT', message: 'Provide a valid email address' },
    })
    const parsed = payload.safeParse(req.body)
    if (!parsed.success) {
      invalid()
      return
    }
    let email: string
    try {
      email = normalizeEmail(parsed.data.email)
    } catch (error) {
      if (error instanceof EmailNormalizationError) invalid()
      else unavailable()
      return
    }
    if (!enroll) {
      unavailable()
      return
    }
    try {
      await enroll(action, email)
    } catch {
      req.log?.error({ event: 'enrollment_failed' }, 'Enrollment unavailable')
      unavailable()
      return
    }
    res.status(202).json({
      success: true,
      data: { message: 'If eligible, you will receive a verification email.' },
    })
  }

  router.post('/register', noStore, limits.registration,
    session, lifetime, csrf, handle('register'))
  router.post('/verify-email/resend', noStore, limits.verificationResend,
    session, lifetime, csrf, handle('resend'))
  const activationInput = z.strictObject({
    token: z.string().length(64).regex(/^[a-f0-9]{64}$/u),
    password: z.string().min(1).max(1_024),
  })
  const activationLimit = rateLimit({
    windowMs: 60_000, limit: 10, standardHeaders: 'draft-8', legacyHeaders: false,
    ipv6Subnet: 56,
    handler: (_req, res) => {
      res.status(429).json({
        success: false, error: { code: 'RATE_LIMITED', message: 'Try again later' },
      })
    },
  })
  router.post('/verify-email', noStore, activationLimit, session, lifetime, csrf, async (req, res) => {
    const fail = (status: number, code: string, message: string) => {
      res.status(status).json({ success: false, error: { code, message } })
    }
    const invalid = () => fail(400, 'INVALID_VERIFICATION', 'Invalid or expired verification')
    const unavailable = () => fail(503, 'ACTIVATION_UNAVAILABLE', 'Activation unavailable')
    const parsed = activationInput.safeParse(req.body)
    if (!parsed.success) return invalid()
    if (!activate) return unavailable()
    try {
      const result = await activate(parsed.data.token, parsed.data.password)
      if (result === 'password') return fail(400, 'INVALID_PASSWORD', 'Choose a different password')
      if (result === 'busy') return fail(429, 'RATE_LIMITED', 'Try again later')
      if (result !== 'activated') return invalid()
      res.status(200).json({ success: true, data: { message: 'Email verified. Please sign in.' } })
    } catch {
      unavailable()
    }
  })
  router.use(sessionStoreErrorHandler)
  return router
}
