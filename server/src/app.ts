import cors from 'cors'
import express, { type Express } from 'express'
import helmet from 'helmet'
import type { Store } from 'express-session'
import type { AuthConfig } from './config/auth.js'
import { env } from './config/env.js'
import { errorHandler } from './middleware/errorHandler.js'
import { notFoundHandler } from './middleware/notFoundHandler.js'
import { requestLogger } from './middleware/requestLogger.js'
import { createAccountRouter } from './modules/auth/account.routes.js'
import type { AccountService } from './modules/auth/account.js'
import type { ActivationHandler } from './modules/auth/activation.js'
import { createEnrollmentRouter } from './modules/auth/enrollment.routes.js'
import type { EnrollmentHandler } from './modules/auth/enrollment.js'
import { createApiRouter } from './routes/index.js'

export type AppOptions = Readonly<{
  authConfig: AuthConfig
  sessionStore: Store
  corsOrigin?: string
  enrollment?: EnrollmentHandler
  activation?: ActivationHandler
  accounts?: AccountService
  pilotDirectory?: string
}>

export function createApp(options?: AppOptions): Express {
  const app = express()
  const corsOrigin = options?.corsOrigin ?? env.CORS_ORIGIN
  const apiRouter = createApiRouter(
    options === undefined
      ? undefined
      : {
          authConfig: options.authConfig,
          sessionStore: options.sessionStore,
          allowedOrigin: corsOrigin,
        },
  )

  if (options?.pilotDirectory) {
    // Only for the hosted service directly behind Render's HTTPS proxy.
    app.set('trust proxy', 1)
    app.use((req, res, next) => {
      if (!req.secure || req.get('host') !== new URL(corsOrigin).host) {
        res.status(400).end()
        return
      }
      next()
    })
  }
  app.use(requestLogger)
  app.use(helmet())
  app.use(cors({
    credentials: true,
    exposedHeaders: ['X-Request-ID'],
    origin(origin, callback) {
      if (!origin || origin === corsOrigin) {
        callback(null, true)
        return
      }

      callback(null, false)
    },
  }))
  app.use(express.json({ limit: '1mb' }))
  if (options) {
    app.use('/api/auth', createAccountRouter(
      options.authConfig, options.sessionStore, corsOrigin, options.accounts, Boolean(options.pilotDirectory),
    ))
    app.use('/api/auth', createEnrollmentRouter(
      options.authConfig, options.sessionStore, corsOrigin, options.enrollment, options.activation,
    ))
  }
  app.use('/api', apiRouter)
  const directory = options?.pilotDirectory
  if (directory) {
    app.get(['/', '/login', '/register', '/verify-email', '/dashboard', '/terms', '/privacy'],
      (_req, res) => {
        res.set('Cache-Control', 'no-store')
        res.sendFile('index.html', { root: directory })
      })
    app.use(express.static(directory, { index: false, redirect: false, dotfiles: 'ignore' }))
  }
  app.use(notFoundHandler)
  app.use(errorHandler)

  return app
}

export default createApp()
