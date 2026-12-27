import { Router } from 'express'
import { isDatabaseReady } from '../../config/database.js'

export const healthRouter = Router()

healthRouter.get('/health', (_request, response) => {
  response.status(200).json({ status: 'ok' })
})

healthRouter.get('/health/live', (_request, response) => {
  response.status(200).json({ status: 'alive' })
})

healthRouter.get('/health/ready', async (_request, response) => {
  response.set('Cache-Control', 'no-store')

  if (await isDatabaseReady()) {
    response.status(200).json({
      status: 'ready',
      checks: { database: 'up' },
    })
    return
  }

  response.status(503).json({
    status: 'not_ready',
    checks: { database: 'down' },
  })
})
