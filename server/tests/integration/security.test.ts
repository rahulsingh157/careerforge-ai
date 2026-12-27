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
  })

  it('does not send a permissive CORS header for a disallowed origin', async () => {
    const response = await request(app)
      .get('/api/health')
      .set('Origin', 'https://disallowed.example.com')

    expect(response.headers['access-control-allow-origin']).toBeUndefined()
  })
})
