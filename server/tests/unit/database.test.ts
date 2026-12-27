import mongoose from 'mongoose'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { connectDatabase, disconnectDatabase } from '../../src/config/database.js'

vi.mock('mongoose', () => ({
  default: {
    connect: vi.fn(),
    disconnect: vi.fn(),
  },
}))

describe('database connection lifecycle', () => {
  beforeEach(() => {
    vi.mocked(mongoose.connect).mockReset()
    vi.mocked(mongoose.disconnect).mockReset()
    vi.mocked(mongoose.connect).mockResolvedValue(mongoose)
    vi.mocked(mongoose.disconnect).mockResolvedValue()
  })

  afterEach(() => {
    vi.restoreAllMocks()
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
})
