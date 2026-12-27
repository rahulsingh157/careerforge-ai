import { describe, expect, it } from 'vitest'
import { parseEnvironment } from '../../src/config/env.js'

describe('parseEnvironment', () => {
  it('uses default development configuration', () => {
    expect(parseEnvironment({})).toEqual({
      PORT: 5000,
      NODE_ENV: 'development',
      CORS_ORIGIN: 'http://localhost:5173',
      LOG_LEVEL: 'info',
    })
  })

  it('accepts a valid custom port', () => {
    expect(parseEnvironment({ PORT: '5055' }).PORT).toBe(5055)
  })

  it.each(['0', '-1', '65536', 'not-a-number'])(
    'rejects invalid port value %s',
    (port) => {
      expect(() => parseEnvironment({ PORT: port })).toThrow(
        'Invalid environment configuration',
      )
    },
  )

  it('rejects an invalid NODE_ENV', () => {
    expect(() => parseEnvironment({ NODE_ENV: 'staging' })).toThrow(
      'NODE_ENV',
    )
  })

  it('rejects an invalid CORS origin', () => {
    expect(() =>
      parseEnvironment({
        NODE_ENV: 'development',
        CORS_ORIGIN: 'ftp://example.com',
      }),
    ).toThrow('CORS_ORIGIN')
  })

  it('requires CORS_ORIGIN in production', () => {
    expect(() =>
      parseEnvironment({ NODE_ENV: 'production' }),
    ).toThrow('CORS_ORIGIN is required')
  })

  it('rejects a wildcard CORS origin in production', () => {
    expect(() =>
      parseEnvironment({
        NODE_ENV: 'production',
        CORS_ORIGIN: '*',
      }),
    ).toThrow('must not be a wildcard')
  })

  it('accepts a production HTTPS origin', () => {
    expect(
      parseEnvironment({
        NODE_ENV: 'production',
        CORS_ORIGIN: 'https://careerforge.example.com',
      }).CORS_ORIGIN,
    ).toBe('https://careerforge.example.com')
  })
})
