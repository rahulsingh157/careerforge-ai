import { createServer } from 'node:http'
import session from 'express-session'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { startServer, type ServerStartupDependencies } from '../../src/server.js'

function createDependencies(
  overrides: Partial<ServerStartupDependencies> = {},
): ServerStartupDependencies {
  return {
    connectDatabase: vi.fn().mockResolvedValue(undefined),
    disconnectDatabase: vi.fn().mockResolvedValue(undefined),
    createSessionStore: vi.fn(() => new session.MemoryStore()),
    startHttpServer: vi.fn().mockResolvedValue(createServer()),
    ...overrides,
  }
}

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('server startup', () => {
  it('does not start the HTTP listener when database connection fails', async () => {
    vi.stubEnv('MONGODB_URI', 'mongodb://127.0.0.1:27017/careerforge')
    const dependencies = createDependencies({
      connectDatabase: vi.fn().mockRejectedValue(
        new Error('synthetic secret in raw database error'),
      ),
    })

    await expect(startServer(dependencies)).rejects.toThrow(
      'Application startup failed',
    )

    expect(dependencies.connectDatabase).toHaveBeenCalledOnce()
    expect(dependencies.disconnectDatabase).toHaveBeenCalledOnce()
    expect(dependencies.startHttpServer).not.toHaveBeenCalled()
  })

  it('rejects missing MongoDB configuration before attempting connections', async () => {
    vi.stubEnv('MONGODB_URI', '')
    const dependencies = createDependencies()

    await expect(startServer(dependencies)).rejects.toThrow(
      'Application startup failed',
    )

    expect(dependencies.connectDatabase).not.toHaveBeenCalled()
    expect(dependencies.startHttpServer).not.toHaveBeenCalled()
  })

  it('connects to the database before starting and returning the HTTP server', async () => {
    vi.stubEnv('MONGODB_URI', 'mongodb://127.0.0.1:27017/careerforge')
    const startupOrder: string[] = []
    const httpServer = createServer()
    const dependencies = createDependencies({
      connectDatabase: vi.fn(async () => {
        startupOrder.push('database')
      }),
      createSessionStore: vi.fn(() => {
        startupOrder.push('session-store')
        return new session.MemoryStore()
      }),
      startHttpServer: vi.fn(async (_port, application) => {
        expect(application).toBeDefined()
        startupOrder.push('http')
        return httpServer
      }),
    })

    const startedServer = await startServer(dependencies)

    expect(startupOrder).toEqual(['database', 'session-store', 'http'])
    expect(startedServer).toBe(httpServer)
  })

  it('does not start HTTP when session store initialization fails', async () => {
    vi.stubEnv('MONGODB_URI', 'mongodb://127.0.0.1:27017/careerforge')
    const dependencies = createDependencies({
      createSessionStore: vi.fn(() => {
        throw new Error('synthetic session store failure')
      }),
    })

    await expect(startServer(dependencies)).rejects.toThrow(
      'Application startup failed',
    )

    expect(dependencies.connectDatabase).toHaveBeenCalledOnce()
    expect(dependencies.disconnectDatabase).toHaveBeenCalledOnce()
    expect(dependencies.startHttpServer).not.toHaveBeenCalled()
  })

  it('rejects invalid authentication before connecting or starting HTTP', async () => {
    vi.stubEnv('SESSION_SECRET', 'invalid-synthetic-secret')
    vi.stubEnv('MONGODB_URI', 'mongodb://127.0.0.1:27017/careerforge')
    const dependencies = createDependencies()

    await expect(startServer(dependencies)).rejects.toThrow(
      'Application startup failed',
    )

    expect(dependencies.connectDatabase).not.toHaveBeenCalled()
    expect(dependencies.disconnectDatabase).not.toHaveBeenCalled()
    expect(dependencies.startHttpServer).not.toHaveBeenCalled()
  })
})
