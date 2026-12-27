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

  it.each([
    'mongodb+srv://fictional_user:fictional%40pass@cluster.example.test/careerforge?retryWrites=true&w=majority',
    'mongodb://fictional_user:fictional%40pass@db-a.example.test:27017/careerforge?tls=true&authSource=admin',
    'mongodb://fictional_user:fictional%40pass@db-a.example.test:27017,db-b.example.test:27017,db-c.example.test:27017/careerforge?tls=true&replicaSet=fictional-rs&authSource=admin',
  ])('accepts valid MongoDB URI formats and options', (uri) => {
    expect(parseEnvironment({ MONGODB_URI: uri }).MONGODB_URI).toBe(uri)
  })

  it('requires a MongoDB URI for actual server startup configuration', () => {
    expect(() =>
      parseEnvironment({}, { requireMongoUri: true }),
    ).toThrow('MONGODB_URI is required')
  })

  it('rejects invalid MongoDB URI protocols without exposing the value', () => {
    const invalidUri = 'https://private.example.com/secret'

    try {
      parseEnvironment({ MONGODB_URI: invalidUri })
      throw new Error('Expected invalid URI to be rejected')
    } catch (error) {
      expect(error).toBeInstanceOf(Error)
      expect((error as Error).message).toContain('MONGODB_URI')
      expect((error as Error).message).not.toContain(invalidUri)
    }
  })

  it.each([
    'mongodb://db-a.example.test:27017,,db-b.example.test:27017/careerforge',
    'mongodb://db-a.example.test:invalid/careerforge',
    'mongodb://fictional_user:invalid%ZZ@db-a.example.test:27017/careerforge',
  ])('rejects malformed MongoDB URI %s', (uri) => {
    expect(() => parseEnvironment({ MONGODB_URI: uri })).toThrow(
      'MONGODB_URI',
    )
  })

  it.each([
    'mongodb://fictional_user:<password>@db-a.example.test:27017/careerforge',
    'mongodb+srv://fictional_user:your_db_password@cluster.example.test/careerforge',
  ])('rejects unresolved MongoDB password placeholders safely', (uri) => {
    try {
      parseEnvironment({ MONGODB_URI: uri })
      throw new Error('Expected unresolved password placeholder to be rejected')
    } catch (error) {
      expect(error).toBeInstanceOf(Error)
      expect((error as Error).message).toContain('MONGODB_URI')
      expect((error as Error).message).not.toContain(uri)
    }
  })
})
