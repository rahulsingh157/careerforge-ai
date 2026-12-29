import express from 'express'
import request from 'supertest'
import { describe, expect, it } from 'vitest'
import { createAuthenticationRateLimiters } from '../../src/modules/auth/rateLimiters.js'

describe('authentication rate limiters', () => {
  it('returns a generic 429 response with standard headers', async () => {
    const app = express()
    const limiters = createAuthenticationRateLimiters()
    app.get('/login', limiters.login, (_request, response) => {
      response.status(204).end()
    })

    for (let attempt = 0; attempt < 10; attempt += 1) {
      const response = await request(app).get('/login')
      expect(response.status).toBe(204)
    }

    const limited = await request(app).get('/login')

    expect(limited.status).toBe(429)
    expect(limited.body).toEqual({
      success: false,
      error: {
        code: 'RATE_LIMITED',
        message: 'Too many requests; try again later',
      },
    })
    expect(limited.headers.ratelimit).toBeDefined()
    expect(limited.headers['ratelimit-policy']).toBeDefined()
    expect(limited.headers['x-ratelimit-limit']).toBeUndefined()
  })

  it('creates isolated limiter state for each factory instance', async () => {
    const app = express()
    app.get(
      '/login',
      createAuthenticationRateLimiters().login,
      (_request, response) => response.status(204).end(),
    )

    const response = await request(app).get('/login')

    expect(response.status).toBe(204)
  })
})
