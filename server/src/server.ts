import app from './app.js'
import { env } from './config/env.js'
import { logger } from './config/logger.js'

const server = app.listen(env.PORT, () => {
  logger.info(
    {
      event: 'server_started',
      port: env.PORT,
      environment: env.NODE_ENV,
    },
    'CareerForge AI API started',
  )
})

server.on('error', (error) => {
  const errorCode =
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    typeof error.code === 'string'
      ? error.code
      : 'SERVER_START_ERROR'

  logger.error(
    {
      event: 'server_start_failed',
      code: errorCode,
    },
    'CareerForge AI API failed to start',
  )
  process.exitCode = 1
})
