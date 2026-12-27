import { afterEach, describe, expect, it, vi } from 'vitest'
import { createLogger } from '../../src/config/logger.js'
import {
  createShutdownHandler,
  SHUTDOWN_TIMEOUT_MS,
  type ShutdownDependencies,
} from '../../src/shutdown.js'

function createTestDependencies(
  overrides: Partial<ShutdownDependencies> = {},
) {
  const logEntries: Array<Record<string, unknown>> = []
  const logger = createLogger({
    enabled: true,
    destination: {
      write(line: string) {
        logEntries.push(JSON.parse(line) as Record<string, unknown>)
      },
    },
  })

  const dependencies: ShutdownDependencies = {
    closeHttpServer: vi.fn().mockResolvedValue(undefined),
    disconnectDatabase: vi.fn().mockResolvedValue(undefined),
    closeAllConnections: vi.fn(),
    setExitCode: vi.fn(),
    forceExit: vi.fn(),
    logger,
    ...overrides,
  }

  return {
    dependencies,
    logEntries,
    shutdown: createShutdownHandler(dependencies),
  }
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.clearAllMocks()
  vi.useRealTimers()
})

describe('graceful shutdown lifecycle', () => {
  it('completes successfully with exit code zero', async () => {
    const { dependencies, logEntries, shutdown } = createTestDependencies()

    await expect(shutdown('SIGINT')).resolves.toBe(0)

    expect(dependencies.closeHttpServer).toHaveBeenCalledOnce()
    expect(dependencies.disconnectDatabase).toHaveBeenCalledOnce()
    expect(dependencies.setExitCode).toHaveBeenCalledWith(0)
    expect(dependencies.forceExit).not.toHaveBeenCalled()
    expect(logEntries.map((entry) => entry.event)).toContain('shutdown_started')
    expect(logEntries.map((entry) => entry.event)).toContain('http_server_closed')
    expect(logEntries.map((entry) => entry.event)).toContain('shutdown_completed')
  })

  it('closes HTTP before disconnecting MongoDB', async () => {
    const order: string[] = []
    const { shutdown } = createTestDependencies({
      closeHttpServer: vi.fn(async () => {
        order.push('http')
      }),
      disconnectDatabase: vi.fn(async () => {
        order.push('database')
      }),
    })

    await shutdown('SIGTERM')

    expect(order).toEqual(['http', 'database'])
  })

  it('runs cleanup once when shutdown signals repeat', async () => {
    let finishHttpClose: () => void = () => undefined
    const httpClose = new Promise<void>((resolve) => {
      finishHttpClose = resolve
    })
    const { dependencies, shutdown } = createTestDependencies({
      closeHttpServer: vi.fn(() => httpClose),
    })

    const firstShutdown = shutdown('SIGINT')
    const repeatedShutdown = shutdown('SIGTERM')

    expect(repeatedShutdown).toBe(firstShutdown)
    expect(dependencies.closeHttpServer).toHaveBeenCalledOnce()
    finishHttpClose()
    await expect(firstShutdown).resolves.toBe(0)
    expect(dependencies.disconnectDatabase).toHaveBeenCalledOnce()
  })

  it('attempts database cleanup and exits non-zero after HTTP close failure', async () => {
    const { dependencies, logEntries, shutdown } = createTestDependencies({
      closeHttpServer: vi.fn().mockRejectedValue(
        new Error('synthetic HTTP close detail'),
      ),
    })

    await expect(shutdown('SIGTERM')).resolves.toBe(1)

    expect(dependencies.disconnectDatabase).toHaveBeenCalledOnce()
    expect(dependencies.setExitCode).toHaveBeenCalledWith(1)
    expect(dependencies.forceExit).toHaveBeenCalledWith(1)
    expect(logEntries.some((entry) => entry.component === 'http_server')).toBe(true)
    expect(JSON.stringify(logEntries)).not.toContain('synthetic HTTP close detail')
  })

  it('exits non-zero after database disconnection failure', async () => {
    const { dependencies, logEntries, shutdown } = createTestDependencies({
      disconnectDatabase: vi.fn().mockRejectedValue(
        new Error('synthetic credential-bearing database detail'),
      ),
    })

    await expect(shutdown('SIGINT')).resolves.toBe(1)

    expect(dependencies.closeHttpServer).toHaveBeenCalledOnce()
    expect(dependencies.setExitCode).toHaveBeenCalledWith(1)
    expect(dependencies.forceExit).toHaveBeenCalledWith(1)
    expect(logEntries.some((entry) => entry.component === 'database')).toBe(true)
    expect(JSON.stringify(logEntries)).not.toContain('synthetic credential-bearing database detail')
  })

  it('force-closes connections and exits non-zero when the deadline expires', async () => {
    vi.useFakeTimers()
    const { dependencies, logEntries, shutdown } = createTestDependencies({
      closeHttpServer: vi.fn(() => new Promise<void>(() => undefined)),
    })

    const shutdownResult = shutdown('SIGTERM')
    await vi.advanceTimersByTimeAsync(SHUTDOWN_TIMEOUT_MS)

    await expect(shutdownResult).resolves.toBe(1)
    expect(dependencies.closeAllConnections).toHaveBeenCalledOnce()
    expect(dependencies.disconnectDatabase).not.toHaveBeenCalled()
    expect(dependencies.setExitCode).toHaveBeenCalledWith(1)
    expect(dependencies.forceExit).toHaveBeenCalledWith(1)
    expect(logEntries.map((entry) => entry.event)).toContain('shutdown_timeout')
    expect(logEntries.map((entry) => entry.event)).toContain('shutdown_failed')
  })

  it('forces exit when database disconnection remains pending until the deadline', async () => {
    vi.useFakeTimers()
    const disconnectDatabase = vi.fn(
      () => new Promise<void>(() => undefined),
    )
    const { dependencies, shutdown } = createTestDependencies({
      disconnectDatabase,
    })

    const firstShutdown = shutdown('SIGTERM')
    const repeatedShutdown = shutdown('SIGINT')

    expect(repeatedShutdown).toBe(firstShutdown)
    await vi.advanceTimersByTimeAsync(SHUTDOWN_TIMEOUT_MS)

    await expect(firstShutdown).resolves.toBe(1)
    expect(dependencies.closeHttpServer).toHaveBeenCalledOnce()
    expect(disconnectDatabase).toHaveBeenCalledOnce()
    expect(dependencies.closeAllConnections).toHaveBeenCalledOnce()
    expect(dependencies.setExitCode).toHaveBeenCalledWith(1)
    expect(dependencies.forceExit).toHaveBeenCalledWith(1)
    expect(vi.getTimerCount()).toBe(0)
  })
})
