import { rateLimit } from 'express-rate-limit'
import type { ErrorResponse } from '../../types/http.js'

const MINUTE_MS = 60_000
const HOUR_MS = 60 * MINUTE_MS

const RATE_LIMIT_CODE = 'RATE_LIMITED'
const RATE_LIMIT_MESSAGE = 'Too many requests; try again later'

function createLimiter(limit: number, windowMs: number) {
  const body: ErrorResponse = {
    success: false,
    error: {
      code: RATE_LIMIT_CODE,
      message: RATE_LIMIT_MESSAGE,
    },
  }

  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    ipv6Subnet: 56,
    handler: (_request, response) => {
      response.status(429).json(body)
    },
  })
}

export function createAuthenticationRateLimiters() {
  return {
    login: createLimiter(10, MINUTE_MS),
    registration: createLimiter(5, HOUR_MS),
    verificationResend: createLimiter(1, MINUTE_MS),
    passwordReset: createLimiter(3, HOUR_MS),
    csrfSession: createLimiter(60, MINUTE_MS),
  }
}
