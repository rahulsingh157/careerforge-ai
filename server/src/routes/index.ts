import { Router } from 'express'
import type { AuthRouteOptions } from '../modules/auth/auth.routes.js'
import { createAuthRouter } from '../modules/auth/auth.routes.js'
import { healthRouter } from '../modules/health/health.routes.js'

export function createApiRouter(authOptions?: AuthRouteOptions): Router {
  const router = Router()
  router.use(healthRouter)
  router.use('/auth', createAuthRouter(authOptions))
  return router
}

export const apiRouter = createApiRouter()
