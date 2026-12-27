import express from 'express'
import request from 'supertest'
import { describe, expect, it, vi } from 'vitest'
import { errorHandler } from '../../src/middleware/errorHandler.js'
import { requestLogger } from '../../src/middleware/requestLogger.js'
import { validateRequest } from '../../src/middleware/validateRequest.js'
import { z } from 'zod'

const bodySchema = z.strictObject({
  email: z.email(),
  name: z.string().min(1),
})

const parsedQuerySchema = z.strictObject({
  page: z.string().regex(/^[1-9]\d*$/).transform(Number).pipe(z.number().int().max(100)),
  active: z.enum(['true', 'false']).transform((value) => value === 'true'),
})

const nestedSchema = z.strictObject({
  profile: z.strictObject({
    email: z.email(),
  }),
  items: z.array(z.strictObject({
    name: z.string().min(3),
  })),
})

const sensitiveSchema = z.strictObject({
  password: z.string().superRefine((value, context) => {
    context.addIssue({ code: 'custom', message: value })
  }),
})

function createValidationFixture() {
  const fixture = express()

  fixture.use(requestLogger)
  fixture.use(express.json())

  fixture.post('/body', validateRequest({ body: bodySchema }), (_request, response) => {
    const body = response.locals.validated.body
    response.json({ email: body.email, name: body.name })
  })

  fixture.post(
    '/defaults',
    validateRequest({
      body: z.object({
        displayName: z.string().trim().default('Guest'),
      }),
    }),
    (_request, response) => {
      response.json(response.locals.validated.body)
    },
  )

  fixture.post(
    '/strict',
    validateRequest({ body: z.strictObject({ title: z.string() }) }),
    (_request, response) => {
      response.json(response.locals.validated.body)
    },
  )

  fixture.get('/query', validateRequest({ query: parsedQuerySchema }), (_request, response) => {
    response.json(response.locals.validated.query)
  })

  fixture.get(
    '/items/:id',
    validateRequest({ params: z.strictObject({ id: z.uuid() }) }),
    (_request, response) => {
      response.json(response.locals.validated.params)
    },
  )

  fixture.post(
    '/combined/:id',
    validateRequest({
      body: z.strictObject({ name: z.string() }),
      query: z.strictObject({ source: z.literal('test') }),
      params: z.strictObject({ id: z.string().min(1) }),
    }),
    (_request, response) => {
      const { body, query, params } = response.locals.validated
      response.json({ body, query, params })
    },
  )

  fixture.post(
    '/nested',
    validateRequest({ body: nestedSchema }),
    (_request, response) => {
      response.json(response.locals.validated.body)
    },
  )

  fixture.post(
    '/record',
    validateRequest({ body: z.record(z.string(), z.number()) }),
    (_request, response) => {
      response.json(response.locals.validated.body)
    },
  )

  fixture.post(
    '/map',
    (request, _response, next) => {
      if (typeof request.body === 'object' && request.body !== null) {
        request.body = new Map(
          Object.entries(request.body as Record<string, unknown>),
        )
      }
      next()
    },
    validateRequest({ body: z.map(z.string(), z.number()) }),
    (_request, response) => {
      response.sendStatus(204)
    },
  )

  fixture.post(
    '/nested-record',
    validateRequest({
      body: z.strictObject({
        metadata: z.record(
          z.string(),
          z.strictObject({ score: z.number() }),
        ),
      }),
    }),
    (_request, response) => {
      response.json(response.locals.validated.body)
    },
  )

  fixture.post(
    '/dynamic-identifiers',
    validateRequest({ body: z.record(z.string(), z.email()) }),
    (_request, response) => {
      response.json(response.locals.validated.body)
    },
  )

  fixture.post(
    '/sensitive',
    validateRequest({ body: sensitiveSchema }),
    (_request, response) => {
      response.json({ accepted: true })
    },
  )

  const downstreamHandler = vi.fn((_request: express.Request, response: express.Response) => {
    response.json({ reached: true })
  })
  fixture.post(
    '/downstream',
    validateRequest({ body: bodySchema }),
    downstreamHandler,
  )

  const asyncFailureHandler = vi.fn(
    (_request: express.Request, response: express.Response) => {
      response.json({ reached: true })
    },
  )
  fixture.post(
    '/async-failure',
    validateRequest({
      body: z.object({
        value: z.string().transform(async () => {
          throw new Error('synthetic async validator secret')
        }),
      }),
    }),
    asyncFailureHandler,
  )

  fixture.use(errorHandler)
  return { asyncFailureHandler, downstreamHandler, fixture }
}

describe('request validation middleware', () => {
  it('passes validated request bodies to downstream handlers', async () => {
    const { fixture } = createValidationFixture()
    const response = await request(fixture)
      .post('/body')
      .send({ email: 'dev@example.com', name: 'Dev' })

    expect(response.status).toBe(200)
    expect(response.body).toEqual({ email: 'dev@example.com', name: 'Dev' })
  })

  it('returns safe details for invalid and missing required body fields', async () => {
    const { fixture } = createValidationFixture()
    const response = await request(fixture)
      .post('/body')
      .send({ email: 'not-an-email', name: '' })

    expect(response.status).toBe(400)
    expect(response.body).toEqual({
      success: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Request validation failed',
        details: [
          { field: 'body.email', message: 'Invalid email address' },
          { field: 'body.name', message: 'Value is too short' },
        ],
      },
    })
    expect(response.headers['x-request-id']).toBeDefined()

    const missing = await request(fixture).post('/body').send({ email: 'dev@example.com' })
    expect(missing.status).toBe(400)
    expect(missing.body.error.details).toContainEqual({
      field: 'body.name',
      message: 'Invalid value',
    })
  })

  it('applies schema transformations and defaults and strips unknown object properties', async () => {
    const { fixture } = createValidationFixture()
    const response = await request(fixture)
      .post('/defaults')
      .send({ displayName: '  CareerForge  ', ignored: 'not returned' })

    expect(response.status).toBe(200)
    expect(response.body).toEqual({ displayName: 'CareerForge' })

    const withDefault = await request(fixture).post('/defaults').send({})
    expect(withDefault.body).toEqual({ displayName: 'Guest' })
  })

  it('rejects unknown properties when a strict request schema is used', async () => {
    const { fixture } = createValidationFixture()
    const attackerKey = 'syntheticSensitiveUnknownProperty'
    const submittedValue = 'synthetic-sensitive-unexpected-value'
    const response = await request(fixture)
      .post('/strict')
      .send({ title: 'Resume', [attackerKey]: submittedValue })

    expect(response.status).toBe(400)
    expect(response.body.error.details).toEqual([
      { field: 'body', message: 'Unrecognized properties are not allowed' },
    ])
    expect(JSON.stringify(response.body)).not.toContain(attackerKey)
    expect(JSON.stringify(response.body)).not.toContain(submittedValue)
  })

  it('rejects prototype-related properties without polluting object prototypes', async () => {
    const { fixture } = createValidationFixture()
    const response = await request(fixture)
      .post('/strict')
      .set('Content-Type', 'application/json')
      .send('{"title":"safe","__proto__":{"polluted":true}}')

    expect(response.status).toBe(400)
    expect(JSON.stringify(response.body)).not.toContain('__proto__')
    expect(({} as Record<string, unknown>)['polluted']).toBeUndefined()
  })

  it('coerces explicitly validated numeric and boolean query strings', async () => {
    const { fixture } = createValidationFixture()
    const response = await request(fixture).get('/query?page=2&active=false')

    expect(response.status).toBe(200)
    expect(response.body).toEqual({ page: 2, active: false })
  })

  it('rejects invalid query parameters, boolean strings and repeated query arrays', async () => {
    const { fixture } = createValidationFixture()

    for (const url of [
      '/query?page=0&active=true',
      '/query?page=1&active=yes',
      '/query?page=1&page=2&active=true',
    ]) {
      const response = await request(fixture).get(url)
      expect(response.status).toBe(400)
      expect(response.body.error.code).toBe('VALIDATION_ERROR')
    }
  })

  it('validates route parameters and returns parsed parameter data', async () => {
    const { fixture } = createValidationFixture()
    const valid = await request(fixture).get('/items/550e8400-e29b-41d4-a716-446655440000')
    const invalid = await request(fixture).get('/items/not-a-uuid')

    expect(valid.status).toBe(200)
    expect(valid.body).toEqual({ id: '550e8400-e29b-41d4-a716-446655440000' })
    expect(invalid.status).toBe(400)
    expect(invalid.body.error.details[0].field).toBe('params.id')
  })

  it('validates body, query and route parameters together', async () => {
    const { fixture } = createValidationFixture()
    const response = await request(fixture)
      .post('/combined/record-1?source=test')
      .send({ name: 'Sample' })

    expect(response.status).toBe(200)
    expect(response.body).toEqual({
      body: { name: 'Sample' },
      query: { source: 'test' },
      params: { id: 'record-1' },
    })
  })

  it('reports nested object and array field paths without exposing submitted values', async () => {
    const { fixture } = createValidationFixture()
    const response = await request(fixture)
      .post('/nested')
      .send({
        profile: { email: 'private-email-value' },
        items: [{ name: 'x' }],
      })

    expect(response.status).toBe(400)
    expect(response.body.error.details).toEqual([
      { field: 'body.profile.email', message: 'Invalid email address' },
      { field: 'body.items[0].name', message: 'Value is too short' },
    ])
    expect(JSON.stringify(response.body)).not.toContain('private-email-value')
  })

  it('replaces dynamic record keys with a wildcard, including nested records', async () => {
    const { fixture } = createValidationFixture()
    const syntheticSecret = 'synthetic-secret-record-key'

    const direct = await request(fixture)
      .post('/record')
      .send({ [syntheticSecret]: 'not-a-number' })
    const nested = await request(fixture)
      .post('/nested-record')
      .send({ metadata: { [syntheticSecret]: { score: 'not-a-number' } } })

    expect(direct.status).toBe(400)
    expect(direct.body.error.details).toEqual([
      { field: 'body[*]', message: 'Invalid value' },
    ])
    expect(JSON.stringify(direct.body)).not.toContain(syntheticSecret)
    expect(nested.status).toBe(400)
    expect(nested.body.error.details).toEqual([
      { field: 'body.metadata[*].score', message: 'Invalid value' },
    ])
    expect(JSON.stringify(nested.body)).not.toContain(syntheticSecret)
    expect(JSON.stringify(nested.body)).not.toContain('not-a-number')
  })

  it('replaces dynamic map keys with a wildcard', async () => {
    const { fixture } = createValidationFixture()
    const syntheticSecret = 'synthetic-secret-map-key'
    const response = await request(fixture)
      .post('/map')
      .send({ [syntheticSecret]: 'not-a-number' })

    expect(response.status).toBe(400)
    expect(response.body.error.details).toEqual([
      { field: 'body[*]', message: 'Invalid value' },
    ])
    expect(JSON.stringify(response.body)).not.toContain(syntheticSecret)
    expect(JSON.stringify(response.body)).not.toContain('not-a-number')
  })

  it('does not expose identifier-shaped attacker-controlled record keys', async () => {
    const { fixture } = createValidationFixture()
    const attackerKey = 'attackerChosenIdentifier'
    const response = await request(fixture)
      .post('/dynamic-identifiers')
      .send({ [attackerKey]: 'invalid-email' })

    expect(response.status).toBe(400)
    expect(response.body.error.details).toEqual([
      { field: 'body[*]', message: 'Invalid email address' },
    ])
    expect(JSON.stringify(response.body)).not.toContain(attackerKey)
    expect(JSON.stringify(response.body)).not.toContain('invalid-email')
  })

  it('does not expose arbitrary custom messages or sensitive field names', async () => {
    const { fixture } = createValidationFixture()
    const submittedSecret = 'synthetic-sensitive-value'
    const response = await request(fixture)
      .post('/sensitive')
      .send({ password: submittedSecret })

    expect(response.status).toBe(400)
    expect(response.body.error.details).toEqual([
      { field: 'body', message: 'Invalid value' },
    ])
    expect(JSON.stringify(response.body)).not.toContain(submittedSecret)
    expect(JSON.stringify(response.body)).not.toContain('password')
  })

  it('returns a generic 500 when an async schema transform throws', async () => {
    const { asyncFailureHandler, fixture } = createValidationFixture()
    const syntheticSecret = 'synthetic async validator secret'
    const response = await request(fixture)
      .post('/async-failure')
      .send({ value: 'input' })
    const serializedResponse = JSON.stringify(response.body)

    expect(response.status).toBe(500)
    expect(response.body).toEqual({
      success: false,
      error: {
        code: 'INTERNAL_SERVER_ERROR',
        message: 'Internal server error',
      },
    })
    expect(serializedResponse).not.toContain(syntheticSecret)
    expect(asyncFailureHandler).not.toHaveBeenCalled()
  })

  it('does not call downstream handlers after validation fails', async () => {
    const { fixture, downstreamHandler } = createValidationFixture()
    const response = await request(fixture)
      .post('/downstream')
      .send({ email: 'invalid' })

    expect(response.status).toBe(400)
    expect(downstreamHandler).not.toHaveBeenCalled()
  })
})
