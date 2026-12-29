import mongoose, { type Connection } from 'mongoose'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createDatabaseTestResource,
  type DatabaseTestResource,
} from '../../tests/database/databaseTestHelper.js'

const memoryServerDoubles = vi.hoisted(() => ({
  start: vi.fn(async (): Promise<void> => undefined),
  stop: vi.fn(async (): Promise<boolean> => true),
  getUri: vi.fn(
    (databaseName: string) =>
      `mongodb://127.0.0.1:27017/${databaseName}`,
  ),
  port: 27_017,
  isPortMissing: false,
}))

vi.mock('mongodb-memory-server-core', () => {
  class MockMongoMemoryServer {
    get instanceInfo(): { readonly port: number } | undefined {
      return memoryServerDoubles.isPortMissing
        ? undefined
        : { port: memoryServerDoubles.port }
    }

    start(): Promise<void> {
      return memoryServerDoubles.start()
    }

    stop(): Promise<boolean> {
      return memoryServerDoubles.stop()
    }

    getUri(databaseName?: string): string {
      return memoryServerDoubles.getUri(databaseName ?? '')
    }
  }

  return { MongoMemoryServer: MockMongoMemoryServer }
})

let dedicatedConnection: Connection | undefined

beforeEach(() => {
  memoryServerDoubles.start.mockReset()
  memoryServerDoubles.start.mockResolvedValue(undefined)
  memoryServerDoubles.stop.mockReset()
  memoryServerDoubles.stop.mockResolvedValue(true)
  memoryServerDoubles.getUri.mockReset()
  memoryServerDoubles.getUri.mockImplementation(
    (databaseName) => `mongodb://127.0.0.1:27017/${databaseName}`,
  )
  memoryServerDoubles.port = 27_017
  memoryServerDoubles.isPortMissing = false

  dedicatedConnection = mongoose.createConnection()
  vi.spyOn(dedicatedConnection, 'asPromise').mockResolvedValue(
    dedicatedConnection,
  )
  vi.spyOn(dedicatedConnection, 'destroy').mockResolvedValue()
  vi.spyOn(mongoose, 'createConnection').mockReturnValue(dedicatedConnection)
})

afterEach(async () => {
  vi.restoreAllMocks()
  if (dedicatedConnection !== undefined) {
    await dedicatedConnection.destroy()
  }
  dedicatedConnection = undefined
})

function getDedicatedConnection(): Connection {
  if (dedicatedConnection === undefined) {
    throw new Error('Test connection was not initialized')
  }
  return dedicatedConnection
}

async function expectRejectedGeneratedUri(
  createUri: (databaseName: string) => string,
): Promise<void> {
  memoryServerDoubles.getUri.mockImplementation(createUri)

  await expect(createDatabaseTestResource()).rejects.toThrow(
    'Disposable MongoDB generated an invalid test URI',
  )
  expect(memoryServerDoubles.getUri).toHaveBeenCalledOnce()
  expect(mongoose.createConnection).not.toHaveBeenCalled()
  expect(memoryServerDoubles.stop).toHaveBeenCalledOnce()
}

async function createReadyResource(): Promise<DatabaseTestResource> {
  return createDatabaseTestResource()
}

describe('disposable database test resource', () => {
  it('creates and cleans up a dedicated connection lifecycle', async () => {
    const connection = getDedicatedConnection()
    const resource = await createReadyResource()

    expect(resource.connection).toBe(connection)
    expect(resource.databaseName).toMatch(/^careerforge_test_[0-9a-f]{32}$/)
    expect(resource.port).toBe(27_017)
    expect(memoryServerDoubles.start).toHaveBeenCalledOnce()
    expect(memoryServerDoubles.getUri).toHaveBeenCalledWith(
      resource.databaseName,
    )
    expect(mongoose.createConnection).toHaveBeenCalledWith(
      `mongodb://127.0.0.1:27017/${resource.databaseName}`,
      expect.objectContaining({
        autoCreate: false,
        autoIndex: false,
        connectTimeoutMS: 10_000,
        serverSelectionTimeoutMS: 10_000,
      }),
    )

    await expect(resource.cleanup()).resolves.toEqual({
      connectionClosed: true,
      serverStopped: true,
    })
    expect(connection.destroy).toHaveBeenCalledOnce()
    expect(memoryServerDoubles.stop).toHaveBeenCalledOnce()
  })

  it('gives actionable guidance when the pinned binary is missing', async () => {
    const missingBinaryError = new Error(
      'MongoBinary.getPath: could not find an valid binary path!',
    )
    memoryServerDoubles.start.mockRejectedValue(missingBinaryError)

    await expect(createDatabaseTestResource()).rejects.toThrow(
      'MongoDB 8.0.40 is not prepared. Run npm run database:prepare from server/.',
    )
    expect(memoryServerDoubles.stop).toHaveBeenCalledOnce()
  })

  it('preserves unexpected startup errors', async () => {
    const startupError = new Error('synthetic startup failure')
    memoryServerDoubles.start.mockRejectedValue(startupError)

    await expect(createDatabaseTestResource()).rejects.toBe(startupError)
    expect(memoryServerDoubles.stop).toHaveBeenCalledOnce()
  })

  it('rejects a wrong hostname with the expected port and database name', async () => {
    await expectRejectedGeneratedUri(
      (databaseName) =>
        `mongodb://localhost:${memoryServerDoubles.port}/${databaseName}`,
    )
  })

  it('rejects a wrong port with the expected hostname and database name', async () => {
    const wrongPort = memoryServerDoubles.port + 1
    await expectRejectedGeneratedUri(
      (databaseName) =>
        `mongodb://127.0.0.1:${wrongPort}/${databaseName}`,
    )
  })

  it('rejects a wrong database name with the expected hostname and port', async () => {
    await expectRejectedGeneratedUri(
      (databaseName) =>
        `mongodb://127.0.0.1:${memoryServerDoubles.port}/wrong_${databaseName}`,
    )
  })

  it('rejects query parameters on otherwise valid generated URI components', async () => {
    await expectRejectedGeneratedUri(
      (databaseName) =>
        `mongodb://127.0.0.1:${memoryServerDoubles.port}/${databaseName}?authSource=admin`,
    )
  })

  it('rejects a missing allocated port', async () => {
    memoryServerDoubles.isPortMissing = true

    await expect(createDatabaseTestResource()).rejects.toThrow(
      'Disposable MongoDB did not report its allocated port',
    )
    expect(mongoose.createConnection).not.toHaveBeenCalled()
    expect(memoryServerDoubles.stop).toHaveBeenCalledOnce()
  })

  it('cleans up when dedicated connection establishment fails', async () => {
    const connectionError = new Error('synthetic connection failure')
    const connection = getDedicatedConnection()
    vi.mocked(connection.asPromise).mockRejectedValue(connectionError)

    await expect(createDatabaseTestResource()).rejects.toBe(connectionError)
    expect(connection.destroy).toHaveBeenCalledOnce()
    expect(memoryServerDoubles.stop).toHaveBeenCalledOnce()
  })

  it('attempts to stop the server when connection destruction fails', async () => {
    const destroyError = new Error('synthetic connection destroy failure')
    const resource = await createReadyResource()
    vi.mocked(resource.connection.destroy).mockRejectedValue(destroyError)

    await expect(resource.cleanup()).rejects.toBe(destroyError)
    expect(memoryServerDoubles.stop).toHaveBeenCalledOnce()
  })

  it('propagates a server stop failure', async () => {
    const stopError = new Error('synthetic server stop failure')
    const resource = await createReadyResource()
    memoryServerDoubles.stop.mockRejectedValue(stopError)

    await expect(resource.cleanup()).rejects.toBe(stopError)
    expect(resource.connection.destroy).toHaveBeenCalledOnce()
  })

  it('preserves multiple cleanup failures in an AggregateError', async () => {
    const destroyError = new Error('synthetic destroy failure')
    const stopError = new Error('synthetic stop failure')
    const resource = await createReadyResource()
    vi.mocked(resource.connection.destroy).mockRejectedValue(destroyError)
    memoryServerDoubles.stop.mockRejectedValue(stopError)

    const cleanup = resource.cleanup()
    await expect(cleanup).rejects.toBeInstanceOf(AggregateError)
    await expect(cleanup).rejects.toMatchObject({
      message: 'Disposable MongoDB cleanup failed',
      errors: [destroyError, stopError],
    })
  })

  it('preserves startup and cleanup failures in an AggregateError', async () => {
    const startupError = new Error('synthetic startup failure')
    const cleanupError = new Error('synthetic stop failure')
    memoryServerDoubles.start.mockRejectedValue(startupError)
    memoryServerDoubles.stop.mockRejectedValue(cleanupError)

    const startup = createDatabaseTestResource()
    await expect(startup).rejects.toMatchObject({
      message: 'Disposable MongoDB startup and cleanup failed',
      errors: [startupError, cleanupError],
    })
  })

  it('shares one in-flight cleanup promise and executes cleanup once', async () => {
    const resource = await createReadyResource()

    const firstCleanup = resource.cleanup()
    const concurrentCleanup = resource.cleanup()

    expect(concurrentCleanup).toBe(firstCleanup)
    await expect(firstCleanup).resolves.toEqual({
      connectionClosed: true,
      serverStopped: true,
    })
    expect(resource.connection.destroy).toHaveBeenCalledOnce()
    expect(memoryServerDoubles.stop).toHaveBeenCalledOnce()
  })

  it('memoizes rejected cleanup without retrying', async () => {
    const destroyError = new Error('synthetic destroy failure')
    const resource = await createReadyResource()
    vi.mocked(resource.connection.destroy).mockRejectedValue(destroyError)

    const firstCleanup = resource.cleanup()
    const repeatedCleanup = resource.cleanup()

    expect(repeatedCleanup).toBe(firstCleanup)
    await expect(firstCleanup).rejects.toBe(destroyError)

    const cleanupAfterRejection = resource.cleanup()
    expect(cleanupAfterRejection).toBe(firstCleanup)
    await expect(cleanupAfterRejection).rejects.toBe(destroyError)
    await expect(repeatedCleanup).rejects.toBe(destroyError)
    expect(resource.connection.destroy).toHaveBeenCalledOnce()
    expect(memoryServerDoubles.stop).toHaveBeenCalledOnce()
  })
})
