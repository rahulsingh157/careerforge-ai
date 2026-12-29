import session from 'express-session'
import request from 'supertest'
import { afterEach, expect, it, vi } from 'vitest'
import { createApp } from '../../src/app.js'
import { parseAuthConfig } from '../../src/config/auth.js'

const origin = 'http://localhost:5173'
const input = { geminiConsent: true, job: 'frontend developer', resume: 'Built a synthetic React project with CSS and REST APIs.' }
const sample = { strength: 'React project', gap: 'Describe tests', edit: 'Built a React UI.', question: 'How did you test it?' }
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

function reply(text: string) {
  return Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text }] } }] })
}

async function setup() {
  vi.stubEnv('CAREERFORGE_GEMINI_KEY', 'synthetic-key')
  const transport = vi.fn<typeof fetch>()
  vi.stubGlobal('fetch', transport)
  const user = { email: 'Owner@example.com', emailVerified: true }
  const agent = request.agent(createApp({
    authConfig: parseAuthConfig({ NODE_ENV: 'test', SESSION_SECRET: '0123456789abcdef'.repeat(4) }),
    sessionStore: new session.MemoryStore(), corsOrigin: origin,
    accounts: {
      login: async () => ({ user, principal: { userId: 'a'.repeat(24), authVersion: 1 } }),
      current: async () => user,
      revokeAll: async () => false,
    },
  }))
  const start = await agent.get('/api/auth/csrf').set('Origin', origin).expect(200)
  const initial = String(start.body.data.csrfToken)
  const login = async () => {
    const response = await agent.post('/api/auth/login').set('Origin', origin)
      .set('X-CSRF-Token', initial).send({ email: user.email, password: 'fixture' }).expect(200)
    return String(response.body.data.csrfToken)
  }
  const post = (csrf: string) => agent.post('/api/auth/resume-review')
    .set('Origin', origin).set('X-CSRF-Token', csrf)
  const answer = (token: string) => agent.post('/api/auth/interview-feedback')
    .set('Origin', origin).set('X-CSRF-Token', token)
  return { transport, initial, login, post, answer }
}

it('checks session, CSRF and limits before using a model', async () => {
  const { transport, initial, login, post } = await setup()
  await post(initial).send(input).expect(401)
  const token = await login()
  await post(initial).send(input).expect(403)
  await post(token).send({ ...input, resume: 'x'.repeat(8001) }).expect(400)
  await post(token).send({ ...input, model: 'untrusted' }).expect(400)
  expect(transport).not.toHaveBeenCalled()
})

it('returns a validated Gemini review without caching', async () => {
  const { transport, login, post } = await setup()
  transport.mockResolvedValueOnce(reply(JSON.stringify(sample)))
  const response = await post(await login()).send(input).expect(200)
  expect(response.body.data).toEqual(sample)
  expect(response.headers['cache-control']).toBe('no-store')
  expect(transport).toHaveBeenCalledWith('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite:generateContent',
    expect.objectContaining({ method: 'POST', redirect: 'error',
      headers: expect.objectContaining({ 'x-goog-api-key': 'synthetic-key' }),
    }))
  const body = String(transport.mock.calls[0]?.[1]?.body)
  expect(body).not.toContain('synthetic-key')
  expect(body).not.toContain('Owner@example.com')
  expect(body).not.toContain('geminiConsent')
})

it('suppresses malformed responses and internal errors', async () => {
  const { transport, login, post } = await setup()
  transport.mockResolvedValueOnce(reply('synthetic-private'))
    .mockRejectedValueOnce(new Error('synthetic-private'))
  const token = await login()
  for (let i = 0; i < 2; i++) {
    const response = await post(token).send(input).expect(503)
    expect(response.text).not.toContain('synthetic-private')
    expect(response.text).not.toContain(input.resume)
  }
})

it('does not contact Gemini without explicit consent and a server key', async () => {
  const { transport, login, post } = await setup()
  const token = await login()
  await post(token).send({ job: input.job, resume: input.resume }).expect(400)
  await post(token).send({ ...input, geminiConsent: false }).expect(400)
  vi.stubEnv('CAREERFORGE_GEMINI_KEY', '')
  await post(token).send(input).expect(503)
  expect(transport).not.toHaveBeenCalled()
})

const attempt = {
  geminiConsent: true, round: 1, question: 'How did you test the form?',
  answer: 'I checked empty input and a successful submission.',
}

it('requires session, CSRF and separate consent for each interview answer', async () => {
  const { answer, login, transport, initial } = await setup()
  await answer(initial).send(attempt).expect(401)
  const token = await login()
  await answer(initial).send(attempt).expect(403)
  await answer(token).send({ ...attempt, geminiConsent: false }).expect(400)
  await answer(token).send({ ...attempt, resume: input.resume }).expect(400)
  await answer(token).send({ ...attempt, round: 4 }).expect(400)
  expect(transport).not.toHaveBeenCalled()
})

it('sends just the round, question and answer as model input', async () => {
  const { answer, login, transport } = await setup()
  const feedback = { observation: 'Two cases covered.', improvement: 'Test network failure.',
    followUp: 'How would you mock a failed response?' }
  transport.mockResolvedValueOnce(reply(JSON.stringify(feedback)))
  const res = await answer(await login()).send(attempt).expect(200)
  expect(res.headers['cache-control']).toBe('no-store')
  expect(res.body.data).toEqual(feedback)
  const sent = JSON.parse(String(transport.mock.calls[0]?.[1]?.body))
  expect(JSON.parse(sent.contents[0].parts[0].text)).toEqual({
    round: 1, question: attempt.question, answer: attempt.answer,
  })
})

it('rejects oversized answers and mismatched feedback without disclosing the answer', async () => {
  const { answer, login, transport } = await setup()
  const token = await login()
  await answer(token).send({ ...attempt, answer: 'a'.repeat(2001) }).expect(400)
  expect(transport).not.toHaveBeenCalled()
  transport.mockResolvedValueOnce(reply(JSON.stringify(sample)))
  const res = await answer(token).send(attempt).expect(503)
  expect(res.text).not.toContain(attempt.answer)
})
