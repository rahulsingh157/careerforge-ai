import { afterEach, describe, expect, it, vi } from 'vitest'
import { startServer, type ServerStartupDependencies } from '../../src/server.js'

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('server startup', () => {
  it('does not start the HTTP listener when database connection fails', async () => {
    vi.stubEnv('MONGODB_URI', 'mongodb://127.0.0.1:27017/careerforge')
    const dependencies: ServerStartupDependencies = {
      connectDatabase: vi.fn().mockRejectedValue(
        new Error('synthetic secret in raw database error'),
      ),
      disconnectDatabase: vi.fn().mockResolvedValue(undefined),
      startHttpServer: vi.fn().mockResolvedValue(undefined),
    }

    await expect(startServer(dependencies)).rejects.toThrow(
      'Application startup failed',
    )

    expect(dependencies.connectDatabase).toHaveBeenCalledOnce()
    expect(dependencies.disconnectDatabase).toHaveBeenCalledOnce()
    expect(dependencies.startHttpServer).not.toHaveBeenCalled()
  })

  it('rejects missing MongoDB configuration before attempting connections', async () => {
    vi.stubEnv('MONGODB_URI', '')
    const dependencies: ServerStartupDependencies = {
      connectDatabase: vi.fn().mockResolvedValue(undefined),
      disconnectDatabase: vi.fn().mockResolvedValue(undefined),
      startHttpServer: vi.fn().mockResolvedValue(undefined),
    }

    await expect(startServer(dependencies)).rejects.toThrow(
      'Application startup failed',
    )

    expect(dependencies.connectDatabase).not.toHaveBeenCalled()
    expect(dependencies.startHttpServer).not.toHaveBeenCalled()
  })
})
