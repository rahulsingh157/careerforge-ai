import express from 'express'
import session from 'express-session'
import request from 'supertest'
import { describe, expect, it } from 'vitest'
import { parseAuthConfig } from '../../src/config/auth.js'
import { createCsrfProtection, CSRF_HEADER_NAME } from '../../src/modules/auth/csrf.js'
import { errorHandler } from '../../src/middleware/errorHandler.js'
import {
  createSessionLifetimeMiddleware,
  createSessionMiddleware,
  initializeAnonymousSession,
  persistSession,
  sessionStoreErrorHandler,
} from '../../src/modules/auth/session.js'

const TEST_ORIGIN = 'http://localhost:5173'
const TEST_SECRET = 'abcdef0123456789'.repeat(4)

function createCsrfApp() {
  const authConfig = parseAuthConfig({
    NODE_ENV: 'test',
    SESSION_SECRET: TEST_SECRET,
  })
  const app = express()

  app.use(createSessionMiddleware(authConfig, new session.MemoryStore()))
  app.use(createSessionLifetimeMiddleware(authConfig))
  app.get('/csrf', (request, response, next) => {
    const csrfToken = initializeAnonymousSession(request, authConfig)
    void persistSession(request)
      .then(() => response.json({ csrfToken }))
      .catch(next)
  })
  app.post(
    '/mutate',
    createCsrfProtection(TEST_ORIGIN),
    (_request, response) => {
      response.status(204).end()
    },
  )
  app.use(sessionStoreErrorHandler)
  app.use(errorHandler)
  return app
}

describe('CSRF protection', () => {
  it('accepts a matching synchronizer token from the configured origin', async () => {
    const agent = request.agent(createCsrfApp())
    const bootstrap = await agent.get('/csrf')
    const csrfToken = bootstrap.body.csrfToken as string

    const response = await agent
      .post('/mutate')
      .set('Origin', TEST_ORIGIN)
      .set(CSRF_HEADER_NAME, csrfToken)

    expect(response.status).toBe(204)
  })

  it.each([
    ['missing', undefined],
    ['malformed', 'not-a-token'],
    ['incorrect', 'A'.repeat(43)],
  ])('rejects a %s token with the same safe response', async (_label, token) => {
    const agent = request.agent(createCsrfApp())
    await agent.get('/csrf')

    let outgoing = agent
      .post('/mutate')
      .set('Origin', TEST_ORIGIN)
    if (token !== undefined) {
      outgoing = outgoing.set(CSRF_HEADER_NAME, token)
    }

    const response = await outgoing

    expect(response.status).toBe(403)
    expect(response.body).toEqual({
      success: false,
      error: {
        code: 'CSRF_TOKEN_INVALID',
        message: 'CSRF token is invalid',
      },
    })
  })

  it('accepts a matching Referer when Origin is absent', async () => {
    const agent = request.agent(createCsrfApp())
    const bootstrap = await agent.get('/csrf')
    const response = await agent
      .post('/mutate')
      .set('Referer', `${TEST_ORIGIN}/account`)
      .set(CSRF_HEADER_NAME, bootstrap.body.csrfToken as string)

    expect(response.status).toBe(204)
  })

  it('rejects requests without an allowed Origin or Referer', async () => {
    const agent = request.agent(createCsrfApp())
    const bootstrap = await agent.get('/csrf')

    const response = await agent
      .post('/mutate')
      .set(CSRF_HEADER_NAME, bootstrap.body.csrfToken as string)

    expect(response.status).toBe(403)
    expect(response.body.error.code).toBe('CSRF_TOKEN_INVALID')
  })

  it('rejects a disallowed Origin even when the session token is valid', async () => {
    const agent = request.agent(createCsrfApp())
    const bootstrap = await agent.get('/csrf')

    const response = await agent
      .post('/mutate')
      .set('Origin', 'https://attacker.example')
      .set(CSRF_HEADER_NAME, bootstrap.body.csrfToken as string)

    expect(response.status).toBe(403)
    expect(response.body.error.code).toBe('CSRF_TOKEN_INVALID')
  })
})
