import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { Server } from 'node:http'
import app from './app.js'
import { connectDatabase, disconnectDatabase } from './config/database.js'
import { parseEnvironment, type Environment } from './config/env.js'
import { logger } from './config/logger.js'
import { createShutdownHandler } from './shutdown.js'

export type ServerStartupDependencies = {
  connectDatabase: (uri: string) => Promise<void>
  disconnectDatabase: () => Promise<void>
  startHttpServer: (port: number) => Promise<Server>
}

function startHttpServer(port: number): Promise<Server> {
  return new Promise((resolveServer, rejectServer) => {
    const server = app.listen(port)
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

const defaultDependencies: ServerStartupDependencies = {
  connectDatabase,
  disconnectDatabase,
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

  let startupPhase: 'database' | 'http' = 'database'

  try {
    await dependencies.connectDatabase(mongoUri)
    startupPhase = 'http'
    const server = await dependencies.startHttpServer(configuration.PORT)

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

const entryPoint = process.argv[1]
if (entryPoint && import.meta.url === pathToFileURL(resolve(entryPoint)).href) {
  void startServer()
    .then(registerShutdownHandlers)
    .catch(() => {
      process.exitCode = 1
    })
}
