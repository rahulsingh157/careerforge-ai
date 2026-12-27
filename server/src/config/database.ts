import mongoose from 'mongoose'
import { env } from './env.js'
import { logger } from './logger.js'

const serverSelectionTimeoutMS = 10_000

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
