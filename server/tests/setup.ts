import { afterEach, beforeEach, vi } from 'vitest'

const syntheticEnvironment = {
  NODE_ENV: 'test',
  PORT: '5000',
  CORS_ORIGIN: 'http://localhost:5173',
  LOG_LEVEL: 'info',
  SESSION_SECRET: 'abcdef0123456789'.repeat(4),
  SESSION_IDLE_TIMEOUT_MINUTES: '30',
  SESSION_ABSOLUTE_TIMEOUT_HOURS: '12',
} as const

function applySyntheticEnvironment(): void {
  Object.assign(process.env, syntheticEnvironment)
  delete process.env.MONGODB_URI
}

vi.mock('dotenv', () => ({
  default: {
    config: vi.fn(() => ({ parsed: {} })),
  },
}))

applySyntheticEnvironment()

beforeEach(() => {
  applySyntheticEnvironment()
})

afterEach(() => {
  vi.unstubAllEnvs()
  applySyntheticEnvironment()
})
