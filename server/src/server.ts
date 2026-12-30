import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { Server } from 'node:http'
import type { Express } from 'express'
import type { Store } from 'express-session'
import { createApp } from './app.js'
import { connectDatabase, disconnectDatabase } from './config/database.js'
import { parseEnvironment, type Environment } from './config/env.js'
import { logger } from './config/logger.js'
import { createMongoSessionStore } from './modules/auth/session.js'
import { PasswordBlocklist } from './modules/auth/password.blocklist.js'
import type { AccountService } from './modules/auth/account.js'
import type { ActivationHandler } from './modules/auth/activation.js'
import type { EnrollmentHandler } from './modules/auth/enrollment.js'
import { createShutdownHandler } from './shutdown.js'

export type ServerStartupDependencies = {
  connectDatabase: (uri: string) => Promise<void>
  disconnectDatabase: () => Promise<void>
  createSessionStore: (authConfig: Environment['auth']) => Store
  createEnrollment?: (config: Environment) => Promise<EnrollmentHandler | undefined>
  createActivation?: (config: Environment) => Promise<ActivationHandler>
  createAccounts?: (config: Environment) => Promise<AccountService>
  startHttpServer: (port: number, application: Express) => Promise<Server>
}

function startHttpServer(port: number, application: Express): Promise<Server> {
  return new Promise((resolveServer, rejectServer) => {
    const server = application.listen(port)
    const onError = (error: Error) => {
      server.removeListener('listening', onListening)
      rejectServer(error)
    }
    const onListening = () => {
      server.removeListener('error', onError)
      resolveServer(server)
    }

    server.once('error', onError)
    server.once('listening', onListening)
  })
}

function developmentList() {
  // Synthetic demo and invited pilot only. Public enrollment needs a maintained dataset.
  return new PasswordBlocklist([
    '123456789012345', '1234567890123456', 'passwordpassword',
    'CareerForge2026', 'correct horse battery staple',
    ...['a', '1', ' ', '0'].flatMap((value) =>
      Array.from({ length: 114 }, (_, index) => value.repeat(index + 15))),
  ])
}

const defaultDependencies: ServerStartupDependencies = {
  connectDatabase,
  disconnectDatabase,
  createSessionStore: (authConfig) => createMongoSessionStore(authConfig),
  async createEnrollment(config) {
    if (!process.env.CAREERFORGE_DEV_EMAIL) return undefined
    const { createDevelopmentEnrollment } = await import('./modules/auth/verificationMail.js')
    const { User } = await import('./modules/users/user.model.js')
    return createDevelopmentEnrollment(
      User, config.NODE_ENV, config.CORS_ORIGIN, process.env,
      () => logger.error({ event: 'verification_delivery_failed' }, 'Verification email unavailable'),
    )
  },
  async createActivation(config) {
    const recipient = process.env.CAREERFORGE_DEV_RECIPIENT
    if (config.NODE_ENV !== 'development' || !recipient ||
        process.env.CAREERFORGE_DEV_EMAIL !== 'resend') {
      throw new Error('Development activation unavailable')
    }
    const { User } = await import('./modules/users/user.model.js')
    const { createActivationHandler } = await import('./modules/auth/activation.js')
    const list = developmentList()
    return createActivationHandler(User, list, recipient)
  },
  async createAccounts(config) {
    const recipient = process.env.CAREERFORGE_DEV_RECIPIENT
    if (config.NODE_ENV !== 'development' || !recipient ||
        process.env.CAREERFORGE_DEV_EMAIL !== 'resend') {
      throw new Error('Development sign-in unavailable')
    }
    const { User } = await import('./modules/users/user.model.js')
    const { createAccountService } = await import('./modules/auth/account.js')
    return createAccountService(User, recipient, developmentList())
  },
  startHttpServer,
}

export async function startServer(
  dependencies: ServerStartupDependencies = defaultDependencies,
): Promise<Server> {
  let configuration: Readonly<Environment>

  try {
    configuration = parseEnvironment(process.env, { requireMongoUri: true })
  } catch {
    logger.error(
      { event: 'startup_failed', code: 'INVALID_ENVIRONMENT' },
      'CareerForge AI API failed to start',
    )
    throw new Error('Application startup failed')
  }

  const mongoUri = configuration.MONGODB_URI
  if (!mongoUri) {
    logger.error(
      { event: 'startup_failed', code: 'INVALID_ENVIRONMENT' },
      'CareerForge AI API failed to start',
    )
    throw new Error('Application startup failed')
  }

  let startupPhase: 'database' | 'session-store' | 'enrollment' | 'http' = 'database'

  try {
    await dependencies.connectDatabase(mongoUri)
    startupPhase = 'session-store'
    const sessionStore = dependencies.createSessionStore(configuration.auth)
    startupPhase = 'enrollment'
    async function existingServices(config: Environment) {
      const enrollment = await dependencies.createEnrollment?.(config)
      const activation = enrollment ? await dependencies.createActivation?.(config) : undefined
      const accounts = activation ? await dependencies.createAccounts?.(config) : undefined
      return {
        ...(accounts ? { accounts } : {}),
        ...(activation ? { activation } : {}),
        ...(enrollment ? { enrollment } : {}),
      }
    }
    const services = dependencies === defaultDependencies && process.env.CAREERFORGE_PILOT
      ? await (await import('./modules/auth/hosted.js')).hostedPilot(
          configuration.CORS_ORIGIN, developmentList(),
          () => logger.error({ event: 'verification_delivery_failed' }, 'Verification unavailable'),
        )
      : await existingServices(configuration)
    const application = createApp({
      ...services,
      authConfig: configuration.auth,
      sessionStore,
      corsOrigin: configuration.CORS_ORIGIN,
    })
    startupPhase = 'http'
    const server = await dependencies.startHttpServer(
      configuration.PORT,
      application,
    )

    logger.info(
      {
        event: 'server_started',
        port: configuration.PORT,
        environment: configuration.NODE_ENV,
      },
      'CareerForge AI API started',
    )
    return server
  } catch {
    logger.error(
      {
        event: 'startup_failed',
        code: startupPhase === 'database'
          ? 'DATABASE_CONNECTION_FAILED'
          : startupPhase === 'session-store'
            ? 'SESSION_STORE_INITIALIZATION_FAILED'
            : startupPhase === 'enrollment'
              ? 'ENROLLMENT_INITIALIZATION_FAILED'
              : 'HTTP_SERVER_START_FAILED',
      },
      'CareerForge AI API failed to start',
    )

    try {
      await dependencies.disconnectDatabase()
    } catch {
      logger.warn(
        { event: 'startup_cleanup_failed', code: 'DATABASE_DISCONNECT_FAILED' },
        'Startup cleanup failed',
      )
    }

    throw new Error('Application startup failed')
  }
}

function registerShutdownHandlers(server: Server): void {
  const shutdown = createShutdownHandler({
    closeHttpServer: () => new Promise<void>((resolveClose, rejectClose) => {
      server.close((error) => {
        if (error) {
          rejectClose(new Error('HTTP server close failed'))
          return
        }

        resolveClose()
      })
    }),
    disconnectDatabase,
    closeAllConnections: () => server.closeAllConnections(),
    setExitCode: (code) => {
      process.exitCode = code
    },
    forceExit: (code) => {
      process.exit(code)
    },
    logger,
  })

  process.on('SIGINT', () => {
    void shutdown('SIGINT')
  })
  process.on('SIGTERM', () => {
    void shutdown('SIGTERM')
  })
}

export async function runHostedServer(): Promise<void> {
  const server = await startServer()
  registerShutdownHandlers(server)
}

const entryPoint = process.argv[1]
if (entryPoint && import.meta.url === pathToFileURL(resolve(entryPoint)).href) {
  void startServer()
    .then(registerShutdownHandlers)
    .catch(() => {
      process.exitCode = 1
    })
}
