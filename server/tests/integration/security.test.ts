import request from 'supertest'
import { describe, expect, it } from 'vitest'
import app from '../../src/app.js'

describe('security middleware', () => {
  it('adds Helmet security headers', async () => {
    const response = await request(app).get('/api/health')

    expect(response.headers['x-content-type-options']).toBe('nosniff')
  })

  it('allows the configured CORS origin', async () => {
    const response = await request(app)
      .get('/api/health')
      .set('Origin', 'http://localhost:5173')

    expect(response.headers['access-control-allow-origin']).toBe(
      'http://localhost:5173',
    )
    expect(response.headers['access-control-allow-credentials']).toBe('true')
    expect(response.headers['access-control-expose-headers']).toContain(
      'X-Request-ID',
    )
  })

  it('does not send a permissive CORS header for a disallowed origin', async () => {
    const response = await request(app)
      .get('/api/health')
      .set('Origin', 'https://disallowed.example.com')

    expect(response.headers['access-control-allow-origin']).toBeUndefined()
  })

  it('adds a generated UUID request ID to an allowed CORS preflight', async () => {
    const response = await request(app)
      .options('/api/health')
      .set('Origin', 'http://localhost:5173')
      .set('Access-Control-Request-Method', 'GET')
      .set('Access-Control-Request-Headers', 'X-CSRF-Token,Content-Type')

    const requestId = response.headers['x-request-id'] as string
    const uuidPattern =
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

    expect(response.headers['access-control-allow-origin']).toBe(
      'http://localhost:5173',
    )
    expect(response.headers['access-control-allow-credentials']).toBe('true')
    expect(response.headers['access-control-allow-headers']).toContain(
      'X-CSRF-Token',
    )
    expect(requestId).toMatch(uuidPattern)
  })
})
