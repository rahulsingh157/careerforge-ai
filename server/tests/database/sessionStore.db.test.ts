import mongoose from 'mongoose'
import session from 'express-session'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { parseAuthConfig } from '../../src/config/auth.js'
import { createMongoSessionStore } from '../../src/modules/auth/session.js'
import {
  createDatabaseTestResource,
  type DatabaseTestResource,
} from './databaseTestHelper.js'

const TEST_SECRET = 'abcdef0123456789'.repeat(4)

function createSessionData(expiresAt: Date): session.SessionData {
  const cookie = new session.Cookie()
  cookie.originalMaxAge = 60_000
  cookie.maxAge = 60_000
  cookie.httpOnly = true
  cookie.path = '/'
  cookie.sameSite = 'lax'
  cookie.expires = expiresAt

  return {
    cookie,
    csrfToken: 'synthetic-csrf-token',
    createdAtMs: Date.now(),
    lastSeenAtMs: Date.now(),
    absoluteExpiresAtMs: Date.now() + 60_000,
  }
}

function setSession(
  store: session.Store,
  sessionId: string,
  value: session.SessionData,
): Promise<void> {
  return new Promise((resolve, reject) => {
    store.set(sessionId, value, (error) => {
      if (error) {
        reject(new Error('Session store write failed'))
        return
      }

      resolve()
    })
  })
}

function getSession(
  store: session.Store,
  sessionId: string,
): Promise<session.SessionData | null> {
  return new Promise((resolve, reject) => {
    store.get(sessionId, (error, value) => {
      if (error) {
        reject(new Error('Session store read failed'))
        return
      }

      resolve(value ?? null)
    })
  })
}

function destroyStoredSession(
  store: session.Store,
  sessionId: string,
): Promise<void> {
  return new Promise((resolve, reject) => {
    store.destroy(sessionId, (error) => {
      if (error) {
        reject(new Error('Session store destruction failed'))
        return
      }

      resolve()
    })
  })
}

describe('MongoDB session store', () => {
  let resource: DatabaseTestResource | undefined
  let store: session.Store | undefined

  beforeAll(async () => {
    resource = await createDatabaseTestResource()
    const authConfig = parseAuthConfig({
      NODE_ENV: 'test',
      SESSION_SECRET: TEST_SECRET,
    })
    store = createMongoSessionStore(authConfig, resource.connection)
  })

  afterAll(async () => {
    if (resource !== undefined) {
      await resource.cleanup()
      expect(resource.connection.readyState).toBe(0)
    }
    expect(mongoose.connection.readyState).toBe(0)
  })

  it('reuses the injected Mongoose connection and persists, reads, and destroys sessions', async () => {
    if (resource === undefined || store === undefined) {
      throw new Error('Disposable session store was not initialized')
    }

    const sessionId = 'synthetic-session-persistence-key'
    const value = createSessionData(new Date(Date.now() + 60_000))
    await setSession(store, sessionId, value)

    const retrieved = await getSession(store, sessionId)
    expect(retrieved?.csrfToken).toBe('synthetic-csrf-token')
    expect(resource.connection.readyState).toBe(1)
    expect(mongoose.connection.readyState).toBe(0)

    await destroyStoredSession(store, sessionId)
    await expect(getSession(store, sessionId)).resolves.toBeNull()
    expect(resource.connection.readyState).toBe(1)
  })

  it('rejects expired sessions independently of the MongoDB TTL cleanup index', async () => {
    if (resource === undefined || store === undefined) {
      throw new Error('Disposable session store was not initialized')
    }

    const expiredSessionId = 'synthetic-expired-session-key'
    await setSession(
      store,
      expiredSessionId,
      createSessionData(new Date(Date.now() - 1_000)),
    )

    await expect(getSession(store, expiredSessionId)).resolves.toBeNull()

    const database = resource.connection.db
    if (database === undefined) {
      throw new Error('Disposable MongoDB database handle was not initialized')
    }

    const indexes = await database.collection('sessions').indexes()
    expect(indexes.some((index) => index.name === 'expires_1')).toBe(false)
  })
})
