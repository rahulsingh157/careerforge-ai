import type { Logger } from 'pino'
import { logger as applicationLogger } from './config/logger.js'

export const SHUTDOWN_TIMEOUT_MS = 10_000

export type ShutdownSignal = 'SIGINT' | 'SIGTERM'

export type ShutdownDependencies = {
  closeHttpServer: () => Promise<void>
  disconnectDatabase: () => Promise<void>
  closeAllConnections: () => void
  setExitCode: (code: number) => void
  forceExit: (code: number) => void
  logger?: Pick<Logger, 'info' | 'error'>
}

export function createShutdownHandler(dependencies: ShutdownDependencies) {
  const shutdownLogger = dependencies.logger ?? applicationLogger
  let shutdownPromise: Promise<number> | undefined

  return (signal: ShutdownSignal): Promise<number> => {
    if (shutdownPromise) {
      return shutdownPromise
    }

    shutdownLogger.info(
      { event: 'shutdown_started', signal },
      'Graceful shutdown started',
    )

    let timedOut = false
    let resolveTimeout: (exitCode: number) => void = () => undefined
    const timeoutPromise = new Promise<number>((resolve) => {
      resolveTimeout = resolve
    })
    const timeout = setTimeout(() => {
      timedOut = true
      shutdownLogger.error(
        { event: 'shutdown_timeout', timeoutMs: SHUTDOWN_TIMEOUT_MS },
        'Graceful shutdown exceeded its deadline',
      )
      shutdownLogger.error(
        { event: 'shutdown_failed', reason: 'timeout' },
        'Graceful shutdown failed',
      )

      try {
        dependencies.closeAllConnections()
      } catch {
        shutdownLogger.error(
          { event: 'shutdown_failed', component: 'http_force_close' },
          'Failed to force-close HTTP connections',
        )
      }

      dependencies.setExitCode(1)
      dependencies.forceExit(1)
      resolveTimeout(1)
    }, SHUTDOWN_TIMEOUT_MS)

    const shutdownWork = async (): Promise<number> => {
      let failed = false

      try {
        await dependencies.closeHttpServer()
        shutdownLogger.info(
          { event: 'http_server_closed' },
          'HTTP server closed',
        )
      } catch {
        failed = true
        shutdownLogger.error(
          { event: 'shutdown_failed', component: 'http_server' },
          'Failed to close HTTP server',
        )
      }

      if (timedOut) {
        return 1
      }

      try {
        await dependencies.disconnectDatabase()
      } catch {
        failed = true
        shutdownLogger.error(
          { event: 'shutdown_failed', component: 'database' },
          'Failed to disconnect database',
        )
      }

      if (timedOut) {
        return 1
      }

      if (failed) {
        try {
          dependencies.closeAllConnections()
        } catch {
          shutdownLogger.error(
            { event: 'shutdown_failed', component: 'http_force_close' },
            'Failed to force-close HTTP connections',
          )
        }

        dependencies.setExitCode(1)
        dependencies.forceExit(1)
        return 1
      }

      shutdownLogger.info(
        { event: 'shutdown_completed' },
        'Graceful shutdown completed',
      )
      dependencies.setExitCode(0)
      return 0
    }

    shutdownPromise = Promise.race([shutdownWork(), timeoutPromise])
      .finally(() => clearTimeout(timeout))

    return shutdownPromise
  }
}
