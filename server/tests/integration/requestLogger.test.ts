import express from 'express'
import request from 'supertest'
import { describe, expect, it } from 'vitest'
import { createLogger } from '../../src/config/logger.js'
import { errorHandler } from '../../src/middleware/errorHandler.js'
import { createRequestLogger } from '../../src/middleware/requestLogger.js'
import { notFoundHandler } from '../../src/middleware/notFoundHandler.js'

function createFixture() {
  const logLines: string[] = []
  const testLogger = createLogger({
    level: 'info',
    enabled: true,
    destination: {
      write(line: string) {
        logLines.push(line)
      },
    },
  })
  const fixture = express()

  fixture.use(createRequestLogger(testLogger))
  fixture.use(express.json({ limit: '1mb' }))
  fixture.get('/success', (_request, response) => {
    response.status(200).json({ status: 'ok' })
  })
  fixture.use(notFoundHandler)
  fixture.use(errorHandler)

  return { fixture, logLines }
}

describe('request logging and correlation', () => {
  it('adds a unique valid UUID request ID to separate responses', async () => {
    const { fixture } = createFixture()

    const first = await request(fixture).get('/success')
    const second = await request(fixture).get('/success')
    const uuidPattern =
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

    expect(first.headers['x-request-id']).toMatch(uuidPattern)
    expect(second.headers['x-request-id']).toMatch(uuidPattern)
    expect(first.headers['x-request-id']).not.toBe(second.headers['x-request-id'])
  })

  it('does not reuse an incoming untrusted request ID', async () => {
    const { fixture } = createFixture()
    const response = await request(fixture)
      .get('/success')
      .set('X-Request-ID', 'untrusted-client-id')

    expect(response.headers['x-request-id']).not.toBe('untrusted-client-id')
  })

  it('adds request IDs to 404 and malformed JSON responses', async () => {
    const { fixture } = createFixture()

    const notFound = await request(fixture).get('/missing')
    const malformed = await request(fixture)
      .post('/success')
      .set('Content-Type', 'application/json')
      .send('{"status":')

    expect(notFound.headers['x-request-id']).toBeDefined()
    expect(malformed.headers['x-request-id']).toBeDefined()
  })

  it('correlates request and response log fields', async () => {
    const { fixture, logLines } = createFixture()
    const response = await request(fixture).get('/success')
    const requestId = response.headers['x-request-id'] as string
    const records = logLines.map((line) => JSON.parse(line) as Record<string, unknown>)
    const matching = records.filter((record) => record.requestId === requestId)

    expect(matching.length).toBeGreaterThan(0)
    expect(matching.some((record) => record.method === 'GET')).toBe(true)
    expect(matching.some((record) => record.pathname === '/success')).toBe(true)
    expect(matching.some((record) => record.statusCode === 200)).toBe(true)
    expect(matching.some((record) =>
      typeof record.durationMs === 'number' &&
      record.durationMs >= 0
    )).toBe(true)
  })

  it('excludes sensitive headers, query values, and bodies from logs', async () => {
    const { fixture, logLines } = createFixture()
    const syntheticSecret = 'synthetic-secret-value'

    await request(fixture)
      .get('/success')
      .set('Authorization', `Bearer ${syntheticSecret}`)
      .set('Cookie', `session=${syntheticSecret}`)
      .query({ token: syntheticSecret, password: syntheticSecret })

    await request(fixture)
      .post('/success')
      .set('Content-Type', 'application/json')
      .set('X-API-Key', syntheticSecret)
      .send({
        password: syntheticSecret,
        resumeContent: syntheticSecret,
        mongoUri: syntheticSecret,
      })

    const serializedLogs = logLines.join('\n')
    expect(serializedLogs).not.toContain(syntheticSecret)
  })

  it('redacts directly logged sensitive fields', () => {
    const logLines: string[] = []
    const testLogger = createLogger({
      level: 'info',
      enabled: true,
      destination: {
        write(line: string) {
          logLines.push(line)
        },
      },
    })

    testLogger.info({
      password: 'synthetic-password',
      token: 'synthetic-token',
      mongoUri: 'mongodb://synthetic',
    }, 'Synthetic sensitive fields')

    const serializedLogs = logLines.join('\n')
    expect(serializedLogs).not.toContain('synthetic-password')
    expect(serializedLogs).not.toContain('synthetic-token')
    expect(serializedLogs).not.toContain('mongodb://synthetic')
  })
})
