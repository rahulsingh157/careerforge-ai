import { createHmac, randomBytes } from 'node:crypto'
import type {
  ErrorRequestHandler,
  Request,
  RequestHandler,
  Response,
} from 'express'
import session from 'express-session'
import MongoStore from 'connect-mongo'
import mongoose, { type Connection } from 'mongoose'
import type { AuthConfig } from '../../config/auth.js'
import type { ErrorResponse } from '../../types/http.js'
import { isCsrfToken } from './csrf.js'

declare module 'express-session' {
  interface SessionData {
    userId?: string
    authVersion?: number
    createdAtMs?: number
    lastSeenAtMs?: number
    absoluteExpiresAtMs?: number
    csrfToken?: string
  }
}

const SESSION_UNAVAILABLE_CODE = 'AUTH_SESSION_UNAVAILABLE'
const SESSION_UNAVAILABLE_MESSAGE = 'Authentication session service unavailable'
const CSRF_TOKEN_BYTES = 32

export type AuthenticatedSessionPrincipal = Readonly<{
  userId: string
  authVersion: number
}>

export class SessionStoreUnavailableError extends Error {
  readonly code = SESSION_UNAVAILABLE_CODE

  constructor() {
    super(SESSION_UNAVAILABLE_MESSAGE)
    this.name = 'SessionStoreUnavailableError'
  }
}

function sessionStoreKey(sessionId: string, secret: string): string {
  return createHmac('sha256', secret)
    .update(sessionId)
    .digest('base64url')
}

class RedactedMongoSessionStore extends session.Store {
  constructor(
    private readonly mongoStore: MongoStore,
    private readonly key: string,
  ) {
    super()
  }

  private storageKey(sessionId: string): string {
    return sessionStoreKey(sessionId, this.key)
  }

  get(
    sessionId: string,
    callback: (
      error: unknown,
      sessionData?: session.SessionData | null,
    ) => void,
  ): void {
    this.mongoStore.get(this.storageKey(sessionId), (error, value) => {
      callback(error ? new SessionStoreUnavailableError() : null, value)
    })
  }

  set(
    sessionId: string,
    sessionData: session.SessionData,
    callback?: (error?: unknown) => void,
  ): void {
    this.mongoStore.set(
      this.storageKey(sessionId),
      sessionData,
      (error) => callback?.(
        error ? new SessionStoreUnavailableError() : undefined,
      ),
    )
  }

  destroy(sessionId: string, callback?: (error?: unknown) => void): void {
    this.mongoStore.destroy(
      this.storageKey(sessionId),
      (error) => callback?.(
        error ? new SessionStoreUnavailableError() : undefined,
      ),
    )
  }

  touch(
    sessionId: string,
    sessionData: session.SessionData,
    callback?: (error?: unknown) => void,
  ): void {
    this.mongoStore.touch(
      this.storageKey(sessionId),
      sessionData,
      (error) => callback?.(
        error ? new SessionStoreUnavailableError() : undefined,
      ),
    )
  }

  all(
    callback: (
      error: unknown,
      sessions?:
        | session.SessionData[]
        | Record<string, session.SessionData>
        | null,
    ) => void,
  ): void {
    this.mongoStore.all((error, sessions) => {
      callback(error ? new SessionStoreUnavailableError() : null, sessions)
    })
  }

  length(callback: (error: unknown, length?: number) => void): void {
    this.mongoStore.length((error, count) => {
      callback(error ? new SessionStoreUnavailableError() : null, count)
    })
  }

  clear(callback?: (error?: unknown) => void): void {
    this.mongoStore.clear((error) => callback?.(
      error ? new SessionStoreUnavailableError() : undefined,
    ))
  }
}

export function createMongoSessionStore(
  authConfig: AuthConfig,
  connection: Connection = mongoose.connection,
): session.Store {
  const database = connection.db
  if (connection.readyState !== 1 || database === undefined) {
    throw new SessionStoreUnavailableError()
  }

  const mongoStore = MongoStore.create({
    client: connection.getClient(),
    dbName: database.databaseName,
    collectionName: 'sessions',
    autoRemove: 'disabled',
    ttl: Math.ceil(authConfig.sessionAbsoluteTimeoutMs / 1_000),
  })

  return new RedactedMongoSessionStore(mongoStore, authConfig.sessionSecret)
}

export function createSessionMiddleware(
  authConfig: AuthConfig,
  store: session.Store,
): RequestHandler {
  return session({
    name: authConfig.sessionCookieName,
    secret: authConfig.sessionSecret,
    store,
    resave: false,
    saveUninitialized: false,
    rolling: false,
    cookie: {
      httpOnly: authConfig.sessionCookie.httpOnly,
      secure: authConfig.sessionCookie.secure,
      sameSite: authConfig.sessionCookie.sameSite,
      path: authConfig.sessionCookie.path,
      maxAge: authConfig.sessionIdleTimeoutMs,
    },
  })
}

function createCsrfToken(): string {
  return randomBytes(CSRF_TOKEN_BYTES).toString('base64url')
}

function hasSessionState(request: Request): boolean {
  const currentSession = request.session
  return currentSession.userId !== undefined ||
    currentSession.authVersion !== undefined ||
    currentSession.createdAtMs !== undefined ||
    currentSession.lastSeenAtMs !== undefined ||
    currentSession.absoluteExpiresAtMs !== undefined ||
    currentSession.csrfToken !== undefined
}

function validSessionTimes(
  request: Request,
  now: number,
  authConfig: AuthConfig,
): boolean {
  const { createdAtMs, lastSeenAtMs, absoluteExpiresAtMs } = request.session

  return Number.isSafeInteger(createdAtMs) &&
    Number.isSafeInteger(lastSeenAtMs) &&
    Number.isSafeInteger(absoluteExpiresAtMs) &&
    createdAtMs !== undefined &&
    lastSeenAtMs !== undefined &&
    absoluteExpiresAtMs !== undefined &&
    createdAtMs <= lastSeenAtMs &&
    lastSeenAtMs <= now &&
    absoluteExpiresAtMs > createdAtMs &&
    absoluteExpiresAtMs <= createdAtMs + authConfig.sessionAbsoluteTimeoutMs &&
    now - lastSeenAtMs < authConfig.sessionIdleTimeoutMs &&
    now < absoluteExpiresAtMs
}

function setSessionCookieLifetime(
  response: Response,
  request: Request,
  remainingAbsoluteLifetimeMs: number,
  authConfig: AuthConfig,
): void {
  const maxAge = Math.min(
    authConfig.sessionIdleTimeoutMs,
    remainingAbsoluteLifetimeMs,
  )

  request.session.cookie.originalMaxAge = maxAge
  request.session.cookie.maxAge = maxAge
  response.setHeader('Cache-Control', 'no-store')
}

export function initializeSession(
  request: Request,
  authConfig: AuthConfig,
  now = Date.now(),
  principal?: AuthenticatedSessionPrincipal,
): string {
  if (
    principal !== undefined &&
    (principal.userId.length === 0 ||
      !Number.isSafeInteger(principal.authVersion) ||
      principal.authVersion < 0)
  ) {
    throw new SessionStoreUnavailableError()
  }

  const csrfToken = createCsrfToken()
  request.session.createdAtMs = now
  request.session.lastSeenAtMs = now
  request.session.absoluteExpiresAtMs =
    now + authConfig.sessionAbsoluteTimeoutMs
  request.session.csrfToken = csrfToken
  delete request.session.userId
  delete request.session.authVersion

  if (principal !== undefined) {
    request.session.userId = principal.userId
    request.session.authVersion = principal.authVersion
  }

  request.session.cookie.originalMaxAge = authConfig.sessionIdleTimeoutMs
  request.session.cookie.maxAge = authConfig.sessionIdleTimeoutMs
  return csrfToken
}

export function initializeAnonymousSession(
  request: Request,
  authConfig: AuthConfig,
  now = Date.now(),
): string {
  if (
    request.session.createdAtMs === undefined ||
    request.session.lastSeenAtMs === undefined ||
    request.session.absoluteExpiresAtMs === undefined
  ) {
    return initializeSession(request, authConfig, now)
  }

  if (!isCsrfToken(request.session.csrfToken)) {
    request.session.csrfToken = createCsrfToken()
  }

  return request.session.csrfToken
}

function regenerate(request: Request): Promise<void> {
  return new Promise((resolve, reject) => {
    request.session.regenerate((error) => {
      if (error) {
        reject(new SessionStoreUnavailableError())
        return
      }

      resolve()
    })
  })
}

export async function regenerateAuthenticatedSession(
  request: Request,
  authConfig: AuthConfig,
  principal: AuthenticatedSessionPrincipal,
  now = Date.now(),
): Promise<string> {
  await regenerate(request)
  return initializeSession(request, authConfig, now, principal)
}

export function persistSession(request: Request): Promise<void> {
  return new Promise((resolve, reject) => {
    request.session.save((error) => {
      if (error) {
        request.session.destroy(() => undefined)
        reject(new SessionStoreUnavailableError())
        return
      }

      resolve()
    })
  })
}

export function destroySession(request: Request): Promise<void> {
  return new Promise((resolve, reject) => {
    request.session.destroy((error) => {
      if (error) {
        reject(new SessionStoreUnavailableError())
        return
      }

      resolve()
    })
  })
}

export function clearSessionCookie(
  response: Response,
  authConfig: AuthConfig,
): void {
  response.clearCookie(authConfig.sessionCookieName, {
    httpOnly: authConfig.sessionCookie.httpOnly,
    secure: authConfig.sessionCookie.secure,
    sameSite: authConfig.sessionCookie.sameSite,
    path: authConfig.sessionCookie.path,
  })
}

export function createSessionLifetimeMiddleware(
  authConfig: AuthConfig,
  now: () => number = Date.now,
): RequestHandler {
  return (request, response, next) => {
    if (!hasSessionState(request)) {
      next()
      return
    }

    const currentTime = now()
    if (!validSessionTimes(request, currentTime, authConfig)) {
      void regenerate(request)
        .then(() => {
          initializeSession(request, authConfig, currentTime)
          next()
        })
        .catch(next)
      return
    }

    const absoluteExpiresAtMs = request.session.absoluteExpiresAtMs
    if (absoluteExpiresAtMs === undefined) {
      next(new SessionStoreUnavailableError())
      return
    }

    request.session.lastSeenAtMs = currentTime
    setSessionCookieLifetime(
      response,
      request,
      absoluteExpiresAtMs - currentTime,
      authConfig,
    )
    next()
  }
}

export const sessionStoreErrorHandler: ErrorRequestHandler = (
  error: unknown,
  request,
  response,
  next,
) => {
  if (response.headersSent) {
    next(error)
    return
  }

  if (!(error instanceof SessionStoreUnavailableError)) {
    next(error)
    return
  }

  response.setHeader('Cache-Control', 'no-store')
  request.log?.error(
    { event: 'auth_session_store_failed', code: error.code },
    'Authentication session store unavailable',
  )

  const body: ErrorResponse = {
    success: false,
    error: {
      code: error.code,
      message: SESSION_UNAVAILABLE_MESSAGE,
    },
  }
  response.status(503).json(body)
}

