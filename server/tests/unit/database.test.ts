import mongoose from 'mongoose'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  connectDatabase,
  DATABASE_READINESS_TIMEOUT_MS,
  disconnectDatabase,
  isDatabaseReady,
} from '../../src/config/database.js'

const databaseMock = vi.hoisted(() => ({
  readyState: 0,
  command: vi.fn(),
}))

vi.mock('mongoose', () => ({
  default: {
    connect: vi.fn(),
    disconnect: vi.fn(),
    connection: {
      get readyState() {
        return databaseMock.readyState
      },
      get db() {
        return { admin: () => ({ command: databaseMock.command }) }
      },
    },
  },
}))

describe('database connection lifecycle', () => {
  beforeEach(() => {
    vi.mocked(mongoose.connect).mockReset()
    vi.mocked(mongoose.disconnect).mockReset()
    vi.mocked(mongoose.connect).mockResolvedValue(mongoose)
    vi.mocked(mongoose.disconnect).mockResolvedValue()
    databaseMock.readyState = 0
    databaseMock.command.mockReset()
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  it('connects with a bounded selection timeout', async () => {
    const uri = 'mongodb://127.0.0.1:27017/careerforge'

    await connectDatabase(uri)

    expect(mongoose.connect).toHaveBeenCalledWith(
      uri,
      expect.objectContaining({
        serverSelectionTimeoutMS: 10_000,
        autoIndex: true,
      }),
    )
  })

  it('throws a safe error when connection fails', async () => {
    const uri = 'mongodb://user:synthetic-secret@unreachable.example/careerforge'
    vi.mocked(mongoose.connect).mockRejectedValue(
      new Error(`Connection failed for ${uri}`),
    )

    await expect(connectDatabase(uri)).rejects.toThrow('MongoDB connection failed')
    await expect(connectDatabase(uri)).rejects.not.toThrow('synthetic-secret')
  })

  it('disconnects through Mongoose', async () => {
    await disconnectDatabase()

    expect(mongoose.disconnect).toHaveBeenCalledOnce()
  })

  it('does not connect to MongoDB when the Express app is imported', async () => {
    await import('../../src/app.js')

    expect(mongoose.connect).not.toHaveBeenCalled()
  })

  it('does not expose raw disconnection errors', async () => {
    vi.mocked(mongoose.disconnect).mockRejectedValue(
      new Error('synthetic database credential'),
    )

    await expect(disconnectDatabase()).rejects.toThrow(
      'MongoDB disconnection failed',
    )
    await expect(disconnectDatabase()).rejects.not.toThrow(
      'synthetic database credential',
    )
  })

  it.each([0, 2, 3])(
    'reports database unavailable for Mongoose state %i',
    async (readyState) => {
      databaseMock.readyState = readyState

      await expect(isDatabaseReady()).resolves.toBe(false)
      expect(databaseMock.command).not.toHaveBeenCalled()
    },
  )

  it('pings through the existing connection when connected', async () => {
    databaseMock.readyState = 1
    databaseMock.command.mockResolvedValue({ ok: 1 })

    await expect(isDatabaseReady()).resolves.toBe(true)

    expect(databaseMock.command).toHaveBeenCalledWith(
      { ping: 1 },
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    )
    expect(mongoose.connect).not.toHaveBeenCalled()
  })

  it('returns unavailable when the readiness ping fails', async () => {
    databaseMock.readyState = 1
    databaseMock.command.mockRejectedValue(
      new Error('synthetic internal database detail'),
    )

    await expect(isDatabaseReady()).resolves.toBe(false)
  })

  it('aborts a ping at the readiness deadline and clears its timer', async () => {
    vi.useFakeTimers()
    databaseMock.readyState = 1
    let pingSignal: AbortSignal | undefined
    databaseMock.command.mockImplementation(
      (_command: unknown, options: { signal: AbortSignal }) => {
        pingSignal = options.signal
        return new Promise((_resolve, reject) => {
          options.signal.addEventListener(
            'abort',
            () => reject(new Error('synthetic ping timeout')),
            { once: true },
          )
        })
      },
    )

    const readinessCheck = isDatabaseReady()
    await vi.advanceTimersByTimeAsync(DATABASE_READINESS_TIMEOUT_MS)

    await expect(readinessCheck).resolves.toBe(false)
    expect(pingSignal?.aborted).toBe(true)
    expect(vi.getTimerCount()).toBe(0)
  })
})
