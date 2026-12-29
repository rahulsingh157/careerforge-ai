import { Writable } from 'node:stream'
import express from 'express'
import type { ErrorRequestHandler } from 'express'
import session from 'express-session'
import request from 'supertest'
import { describe, expect, it } from 'vitest'
import { createApp } from '../../src/app.js'
import { parseAuthConfig } from '../../src/config/auth.js'
import { createLogger } from '../../src/config/logger.js'
import { errorHandler } from '../../src/middleware/errorHandler.js'
import { createRequestLogger } from '../../src/middleware/requestLogger.js'
import { createCsrfProtection, CSRF_HEADER_NAME } from '../../src/modules/auth/csrf.js'
import {
  clearSessionCookie,
  createSessionLifetimeMiddleware,
  createSessionMiddleware,
  destroySession,
  initializeAnonymousSession,
  persistSession,
  regenerateAuthenticatedSession,
  SessionStoreUnavailableError,
  sessionStoreErrorHandler,
} from '../../src/modules/auth/session.js'

const TEST_ORIGIN = 'http://localhost:5173'
const TEST_SECRET = 'abcdef0123456789'.repeat(4)

function createAuthConfig(
  overrides: Readonly<Record<string, unknown>> = {},
) {
  return parseAuthConfig({
    NODE_ENV: 'test',
    SESSION_SECRET: TEST_SECRET,
    ...overrides,
  })
}

function getSetCookieHeader(
  cookieHeader: string | string[] | undefined,
): string {
  const header = Array.isArray(cookieHeader) ? cookieHeader[0] : cookieHeader
  if (header === undefined || header.length === 0) {
    throw new Error('Expected a session cookie')
  }

  return header
}

function getCookiePair(cookieHeader: string | string[] | undefined): string {
  const cookiePair = getSetCookieHeader(cookieHeader).split(';')[0]
  if (cookiePair === undefined || cookiePair.length === 0) {
    throw new Error('Expected a session cookie')
  }

  return cookiePair
}

function getStoreLength(store: session.MemoryStore): Promise<number> {
  return new Promise((resolve, reject) => {
    store.length((error, length) => {
      if (error || length === undefined) {
        reject(new Error('Could not inspect synthetic session store'))
        return
      }

      resolve(length)
    })
  })
}

function createLifecycleTestApp(
  authConfig = createAuthConfig(),
  now: { value: number } = { value: 1_000_000 },
) {
  const app = express()
  app.use(createSessionMiddleware(authConfig, new session.MemoryStore()))
  app.use(createSessionLifetimeMiddleware(authConfig, () => now.value))

  app.get('/csrf', (request, response, next) => {
    const csrfToken = initializeAnonymousSession(
      request,
      authConfig,
      now.value,
    )
    void persistSession(request)
      .then(() => response.json({
        csrfToken,
        createdAtMs: request.session.createdAtMs,
        maxAge: request.session.cookie.originalMaxAge,
      }))
      .catch(next)
  })

  app.get('/regenerate', (request, response, next) => {
    void regenerateAuthenticatedSession(
      request,
      authConfig,
      { userId: 'synthetic-user', authVersion: 1 },
      now.value,
    )
      .then((csrfToken) => persistSession(request).then(() => {
        response.json({
          csrfToken,
          userId: request.session.userId,
        })
      }))
      .catch(next)
  })

  app.get('/whoami', (request, response) => {
    response.json({
      authenticated: typeof request.session.userId === 'string',
      userId: request.session.userId ?? null,
      maxAge: request.session.cookie.originalMaxAge,
    })
  })
  app.post(
    '/mutate',
    createCsrfProtection(TEST_ORIGIN),
    (_request, response) => response.status(204).end(),
  )

  app.post('/destroy', (request, response, next) => {
    void destroySession(request)
      .then(() => {
        clearSessionCookie(response, authConfig)
        response.status(204).end()
      })
      .catch(next)
  })

  app.use(sessionStoreErrorHandler)
  app.use(errorHandler)
  return app
}

describe('authentication session infrastructure', () => {
  it('creates an anonymous CSRF session and persists it before responding', async () => {
    const response = await request(
      createApp({
        authConfig: createAuthConfig(),
        sessionStore: new session.MemoryStore(),
        corsOrigin: TEST_ORIGIN,
      }),
    )
      .get('/api/auth/csrf')
      .set('Origin', TEST_ORIGIN)

    expect(response.status).toBe(200)
    expect(response.body.success).toBe(true)
    expect(response.body.data.csrfToken).toMatch(/^[A-Za-z0-9_-]{43}$/u)
    expect(response.headers['cache-control']).toBe('no-store')
    expect(response.headers['access-control-allow-credentials']).toBe('true')

    const cookies = response.headers['set-cookie']
    expect(cookies).toBeDefined()
    const cookieHeader = Array.isArray(cookies) ? cookies[0] : cookies
    expect(cookieHeader).toContain('careerforge.sid=')
    expect(cookieHeader).toContain('HttpOnly')
    expect(cookieHeader).toContain('SameSite=Lax')
    expect(cookieHeader).toContain('Path=/')
    expect(cookieHeader).not.toContain('Domain=')
    expect(JSON.stringify(response.body)).not.toContain('sessionID')
  })

  it('reuses an existing anonymous CSRF token', async () => {
    const agent = request.agent(createApp({
      authConfig: createAuthConfig(),
      sessionStore: new session.MemoryStore(),
      corsOrigin: TEST_ORIGIN,
    }))

    const first = await agent.get('/api/auth/csrf')
    const second = await agent.get('/api/auth/csrf')

    expect(second.body.data.csrfToken).toBe(first.body.data.csrfToken)
  })

  it('uses the __Host cookie with Secure and without Domain in production', async () => {
    const productionConfig = createAuthConfig({ NODE_ENV: 'production' })
    const app = createApp({
      authConfig: productionConfig,
      sessionStore: new session.MemoryStore(),
      corsOrigin: 'https://careerforge.example',
    })
    app.set('trust proxy', 'loopback')

    const response = await request(app)
      .get('/api/auth/csrf')
      .set('Origin', 'https://careerforge.example')
      .set('X-Forwarded-Proto', 'https')

    const cookies = response.headers['set-cookie']
    const cookieHeader = Array.isArray(cookies) ? cookies[0] : cookies
    expect(cookieHeader).toContain('__Host-careerforge.sid=')
    expect(cookieHeader).toContain('Secure')
    expect(cookieHeader).toContain('HttpOnly')
    expect(cookieHeader).toContain('SameSite=Lax')
    expect(cookieHeader).toContain('Path=/')
    expect(cookieHeader).not.toContain('Domain=')
  })

  it('regenerates the session and rotates the CSRF token', async () => {
    const app = createLifecycleTestApp()
    const agent = request.agent(app)
    const anonymous = await agent.get('/csrf')
    const oldCookie = getCookiePair(anonymous.headers['set-cookie'])
    const authenticated = await agent.get('/regenerate')
    const newCookie = getCookiePair(authenticated.headers['set-cookie'])

    expect(authenticated.body.userId).toBe('synthetic-user')
    expect(authenticated.body.csrfToken).not.toBe(anonymous.body.csrfToken)
    expect(newCookie).not.toBe(oldCookie)

    const oldTokenResponse = await agent
      .post('/mutate')
      .set('Origin', TEST_ORIGIN)
      .set(CSRF_HEADER_NAME, anonymous.body.csrfToken as string)
    expect(oldTokenResponse.status).toBe(403)

    const oldCookieResponse = await request(app)
      .get('/whoami')
      .set('Cookie', oldCookie)
    expect(oldCookieResponse.body.authenticated).toBe(false)
  })

  it('destroys an authenticated session and prevents its old cookie from restoring it', async () => {
    const app = createLifecycleTestApp()
    const agent = request.agent(app)
    await agent.get('/csrf')
    const authenticated = await agent.get('/regenerate')
    const oldCookie = getCookiePair(authenticated.headers['set-cookie'])

    const destroyed = await agent.post('/destroy')
    const cookieHeader = getSetCookieHeader(destroyed.headers['set-cookie'])

    expect(destroyed.status).toBe(204)
    expect(cookieHeader).toContain('careerforge.sid=')
    expect(cookieHeader).toMatch(/Max-Age=0|Expires=/u)

    const staleCookieResponse = await request(app)
      .get('/whoami')
      .set('Cookie', oldCookie)
    expect(staleCookieResponse.body.authenticated).toBe(false)
  })

  it('expires an authenticated idle session at the exact boundary', async () => {
    const authConfig = createAuthConfig({
      SESSION_IDLE_TIMEOUT_MINUTES: '1',
    })
    const clock = { value: 1_000_000 }
    const agent = request.agent(createLifecycleTestApp(authConfig, clock))
    await agent.get('/csrf')
    const authenticated = await agent.get('/regenerate')
    expect(authenticated.body.userId).toBe('synthetic-user')

    clock.value += authConfig.sessionIdleTimeoutMs
    const expired = await agent.get('/whoami')

    expect(expired.body.authenticated).toBe(false)
  })

  it('caps authenticated idle renewal and removes the principal at absolute expiry', async () => {
    const authConfig = createAuthConfig({
      SESSION_IDLE_TIMEOUT_MINUTES: '60',
      SESSION_ABSOLUTE_TIMEOUT_HOURS: '2',
    })
    const clock = { value: 1_000_000 }
    const agent = request.agent(createLifecycleTestApp(authConfig, clock))
    await agent.get('/csrf')
    await agent.get('/regenerate')

    clock.value += 59 * 60_000
    expect((await agent.get('/whoami')).body.authenticated).toBe(true)
    clock.value += 30 * 60_000
    const capped = await agent.get('/whoami')

    expect(capped.body.maxAge).toBe(31 * 60_000)
    expect(capped.body.authenticated).toBe(true)

    clock.value += 31 * 60_000
    const expired = await agent.get('/whoami')
    expect(expired.body.authenticated).toBe(false)
  })

  it('returns a safe 503 without saving or issuing a cookie after persistence failure', async () => {
    const sensitiveStoreFailure = 'synthetic-store-error-secret'
    const logLines: string[] = []
    const destination = new Writable({
      write(chunk: Buffer | string, _encoding, callback) {
        logLines.push(chunk.toString())
        callback()
      },
    })
    const persistedSessions = new Map<string, session.SessionData>()
    class FailingStore extends session.Store {
      get(
        _sessionId: string,
        callback: (error: unknown, value?: session.SessionData | null) => void,
      ): void {
        callback(new Error(sensitiveStoreFailure))
      }

      set(
        sessionId: string,
        value: session.SessionData,
        callback?: (error?: unknown) => void,
      ): void {
        persistedSessions.set(sessionId, value)
        callback?.(new Error(sensitiveStoreFailure))
      }

      destroy(
        sessionId: string,
        callback?: (error?: unknown) => void,
      ): void {
        persistedSessions.delete(sessionId)
        callback?.()
      }
    }

    const authConfig = createAuthConfig()
    const app = express()
    app.use(createRequestLogger(createLogger({
      level: 'error',
      destination,
      enabled: true,
    })))
    app.use(createSessionMiddleware(authConfig, new FailingStore()))
    app.get('/csrf', (request, response, next) => {
      initializeAnonymousSession(request, authConfig)
      void persistSession(request)
        .then(() => response.status(200).end())
        .catch(next)
    })
    app.use(sessionStoreErrorHandler)
    app.use(errorHandler)

    const response = await request(app).get('/csrf')

    expect(response.status).toBe(503)
    expect(response.headers['cache-control']).toBe('no-store')
    expect(response.headers['set-cookie']).toBeUndefined()
    expect(response.body.error.code).toBe('AUTH_SESSION_UNAVAILABLE')
    expect(JSON.stringify(response.body)).not.toContain(sensitiveStoreFailure)
    expect(logLines.join('')).not.toContain(sensitiveStoreFailure)
    expect(logLines.join('')).toContain('AUTH_SESSION_UNAVAILABLE')
    expect(persistedSessions.size).toBe(0)
  })

  it('delegates session errors when response headers were already sent', async () => {
    const app = express()
    app.get('/headers-sent', (_request, response, next) => {
      response.write('started')
      next(new SessionStoreUnavailableError())
    })
    app.use(sessionStoreErrorHandler)
    const delegatedErrorHandler: ErrorRequestHandler = (
      error,
      _request,
      response,
      _next,
    ) => {
      response.end(
        error instanceof SessionStoreUnavailableError
          ? 'delegated'
          : 'unexpected',
      )
    }
    app.use(delegatedErrorHandler)

    const response = await request(app).get('/headers-sent')

    expect(response.status).toBe(200)
    expect(response.text).toBe('starteddelegated')
  })

  it('fails closed for CSRF bootstrap when no runtime session store is configured', async () => {
    const response = await request(createApp()).get('/api/auth/csrf')

    expect(response.status).toBe(503)
    expect(response.headers['cache-control']).toBe('no-store')
    expect(response.headers['set-cookie']).toBeUndefined()
    expect(response.body.error.code).toBe('AUTH_SESSION_UNAVAILABLE')
  })

  it('rejects disallowed and malformed bootstrap origins before creating a session', async () => {
    for (const origin of [
      'https://attacker.example',
      'null',
      'not an origin',
    ]) {
      const store = new session.MemoryStore()
      const response = await request(createApp({
        authConfig: createAuthConfig(),
        sessionStore: store,
        corsOrigin: TEST_ORIGIN,
      }))
        .get('/api/auth/csrf')
        .set('Origin', origin)

      expect(response.status).toBe(403)
      expect(response.headers['set-cookie']).toBeUndefined()
      expect(response.body.error.code).toBe('CSRF_ORIGIN_INVALID')
      expect(await getStoreLength(store)).toBe(0)
    }
  })

  it('accepts a matching bootstrap Referer when Origin is absent', async () => {
    const response = await request(createApp({
      authConfig: createAuthConfig(),
      sessionStore: new session.MemoryStore(),
      corsOrigin: TEST_ORIGIN,
    }))
      .get('/api/auth/csrf')
      .set('Referer', `${TEST_ORIGIN}/account`)

    expect(response.status).toBe(200)
    expect(response.body.success).toBe(true)
  })

  it('keeps the import-safe app health endpoint independent of a session store', async () => {
    const response = await request(createApp()).get('/api/health/live')

    expect(response.status).toBe(200)
    expect(response.body).toEqual({ status: 'alive' })
  })
})
