import mongoose from 'mongoose'
import { env } from './env.js'
import { logger } from './logger.js'

const serverSelectionTimeoutMS = 10_000
export const DATABASE_READINESS_TIMEOUT_MS = 2_000

export async function connectDatabase(uri: string): Promise<void> {
  try {
    await mongoose.connect(uri, {
      serverSelectionTimeoutMS,
      autoIndex: env.NODE_ENV !== 'production',
    })

    logger.info(
      { event: 'database_connected' },
      'MongoDB connection established',
    )
  } catch {
    throw new Error('MongoDB connection failed')
  }
}

export async function disconnectDatabase(): Promise<void> {
  try {
    await mongoose.disconnect()
    logger.info(
      { event: 'database_disconnected' },
      'MongoDB connection closed',
    )
  } catch {
    throw new Error('MongoDB disconnection failed')
  }
}

export async function isDatabaseReady(): Promise<boolean> {
  const connection = mongoose.connection
  if (connection.readyState !== 1 || !connection.db) {
    return false
  }

  const abortController = new AbortController()
  const timeout = setTimeout(
    () => abortController.abort(),
    DATABASE_READINESS_TIMEOUT_MS,
  )

  try {
    await connection.db.admin().command(
      { ping: 1 },
      { signal: abortController.signal },
    )
    return true
  } catch {
    return false
  } finally {
    clearTimeout(timeout)
  }
}
