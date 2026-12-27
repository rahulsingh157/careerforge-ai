import request from 'supertest'
import { describe, expect, it } from 'vitest'
import express from 'express'
import app from '../../src/app.js'
import { errorHandler } from '../../src/middleware/errorHandler.js'
import { AppError } from '../../src/utils/AppError.js'

describe('HTTP error handling', () => {
  it('returns HTTP 404 for an unknown endpoint', async () => {
    const response = await request(app).get('/api/not-a-real-route')

    expect(response.status).toBe(404)
    expect(response.body).toEqual({
      success: false,
      error: {
        code: 'NOT_FOUND',
        message: 'Route not found',
      },
    })
  })

  it('returns HTTP 400 for malformed JSON', async () => {
    const response = await request(app)
      .post('/api/health')
      .set('Content-Type', 'application/json')
      .send('{"status":')

    expect(response.status).toBe(400)
    expect(response.body).toEqual({
      success: false,
      error: {
        code: 'MALFORMED_JSON',
        message: 'Malformed JSON request body',
      },
    })
  })

  it('does not classify unrelated status-400 errors as malformed JSON', async () => {
    const fixture = express()
    fixture.get('/fixture-error', (_request, _response, next) => {
      next(Object.assign(new Error('synthetic private parser detail'), { status: 400 }))
    })
    fixture.use(errorHandler)

    const response = await request(fixture).get('/fixture-error')

    expect(response.status).toBe(400)
    expect(response.body).toEqual({
      success: false,
      error: {
        code: 'BAD_REQUEST',
        message: 'Bad request',
      },
    })
    expect(JSON.stringify(response.body)).not.toContain('synthetic private parser detail')
  })

  it('returns HTTP 413 for oversized JSON', async () => {
    const response = await request(app)
      .post('/api/health')
      .set('Content-Type', 'application/json')
      .send({ data: 'x'.repeat(1_100_000) })

    expect(response.status).toBe(413)
    expect(response.body).toEqual({
      success: false,
      error: {
        code: 'PAYLOAD_TOO_LARGE',
        message: 'Request body exceeds the size limit',
      },
    })
  })

  it('returns a known AppError with its stable code', async () => {
    const fixture = express()
    fixture.get('/fixture-error', (_request, _response, next) => {
      next(new AppError('Safe fixture message', 409, 'RESOURCE_CONFLICT'))
    })
    fixture.use(errorHandler)

    const response = await request(fixture).get('/fixture-error')

    expect(response.status).toBe(409)
    expect(response.body).toEqual({
      success: false,
      error: {
        code: 'RESOURCE_CONFLICT',
        message: 'Safe fixture message',
      },
    })
  })

  it('returns a safe HTTP 500 for unexpected and internal errors', async () => {
    const fixture = express()
    fixture.get('/fixture-error', () => {
      throw new Error('secret database credentials at /private/path')
    })
    fixture.use(errorHandler)

    const response = await request(fixture).get('/fixture-error')

    expect(response.status).toBe(500)
    expect(response.body).toEqual({
      success: false,
      error: {
        code: 'INTERNAL_SERVER_ERROR',
        message: 'Internal server error',
      },
    })
    expect(JSON.stringify(response.body)).not.toContain('secret')
    expect(JSON.stringify(response.body)).not.toContain('/private/path')
  })

  it('propagates rejected asynchronous route handlers through Express 5', async () => {
    const fixture = express()
    fixture.get('/fixture-error', async () => {
      await Promise.resolve()
      throw new Error('private async failure')
    })
    fixture.use(errorHandler)

    const response = await request(fixture).get('/fixture-error')

    expect(response.status).toBe(500)
    expect(response.body).toEqual({
      success: false,
      error: {
        code: 'INTERNAL_SERVER_ERROR',
        message: 'Internal server error',
      },
    })
  })
})
