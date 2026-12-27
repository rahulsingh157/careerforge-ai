import request from 'supertest'
import { describe, expect, it } from 'vitest'
import app from '../../src/app.js'

describe('HTTP error handling', () => {
  it('returns HTTP 404 for an unknown endpoint', async () => {
    const response = await request(app).get('/api/not-a-real-route')

    expect(response.status).toBe(404)
    expect(response.body).toEqual({
      status: 'error',
      message: 'Route not found',
    })
  })

  it('returns HTTP 400 for malformed JSON', async () => {
    const response = await request(app)
      .post('/api/health')
      .set('Content-Type', 'application/json')
      .send('{"status":')

    expect(response.status).toBe(400)
  })
})
