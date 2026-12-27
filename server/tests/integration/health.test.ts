import request from 'supertest'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import app from '../../src/app.js'

const readinessMock = vi.hoisted(() => ({
  check: vi.fn<() => Promise<boolean>>(),
}))

vi.mock('../../src/config/database.js', () => ({
  isDatabaseReady: readinessMock.check,
}))

beforeEach(() => {
  readinessMock.check.mockReset()
})

describe('GET /api/health', () => {
  it('returns HTTP 200 and the expected health response', async () => {
    const response = await request(app).get('/api/health')

    expect(response.status).toBe(200)
    expect(response.body).toEqual({ status: 'ok' })
    expect(response.headers['x-request-id']).toBeDefined()
  })

  it('returns a lightweight live response without checking MongoDB', async () => {
    const response = await request(app).get('/api/health/live')

    expect(response.status).toBe(200)
    expect(response.body).toEqual({ status: 'alive' })
    expect(response.headers['x-request-id']).toBeDefined()
    expect(readinessMock.check).not.toHaveBeenCalled()
  })

  it('returns ready when the database ping succeeds', async () => {
    readinessMock.check.mockResolvedValue(true)

    const response = await request(app).get('/api/health/ready')

    expect(response.status).toBe(200)
    expect(response.body).toEqual({
      status: 'ready',
      checks: { database: 'up' },
    })
    expect(response.headers['cache-control']).toBe('no-store')
    expect(response.headers['x-request-id']).toBeDefined()
  })

  it('returns a safe unavailable response when the database is down', async () => {
    readinessMock.check.mockResolvedValue(false)

    const response = await request(app).get('/api/health/ready')

    expect(response.status).toBe(503)
    expect(response.body).toEqual({
      status: 'not_ready',
      checks: { database: 'down' },
    })
    expect(response.headers['cache-control']).toBe('no-store')
    expect(response.headers['x-request-id']).toBeDefined()
    expect(JSON.stringify(response.body)).not.toContain('database host')
  })
})
