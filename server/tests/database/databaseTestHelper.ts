import { randomUUID } from 'node:crypto'
import mongoose, { type Connection } from 'mongoose'
import { MongoMemoryServer } from 'mongodb-memory-server-core'
import {
  TEST_DATABASE_MONGO_VERSION,
  withTestDatabaseBinaryConfiguration,
} from './testDatabaseBinary.js'

const serverSelectionTimeoutMS = 10_000
const launchTimeout = 30_000

export interface DatabaseTestCleanupResult {
  readonly connectionClosed: boolean
  readonly serverStopped: boolean
}

export interface DatabaseTestResource {
  readonly connection: Connection
  readonly databaseName: string
  readonly port: number
  cleanup(): Promise<DatabaseTestCleanupResult>
}

function validateGeneratedUri(
  uri: string,
  databaseName: string,
  expectedPort: number,
): void {
  const match = /^mongodb:\/\/127\.0\.0\.1:(\d+)\/([a-zA-Z0-9_]+)$/.exec(uri)
  if (
    match === null ||
    Number(match[1]) !== expectedPort ||
    match[2] !== databaseName
  ) {
    throw new Error('Disposable MongoDB generated an invalid test URI')
  }
}

function combineErrors(message: string, errors: readonly unknown[]): Error {
  if (errors.length === 1 && errors[0] instanceof Error) {
    return errors[0]
  }
  return new AggregateError(errors, message)
}

async function closeResources(
  connection: Connection | undefined,
  server: MongoMemoryServer,
): Promise<DatabaseTestCleanupResult> {
  const errors: unknown[] = []
  let connectionClosed = connection === undefined
  let serverStopped = false

  try {
    if (connection !== undefined) {
      await connection.destroy()
      connectionClosed = connection.readyState === 0
    }
  } catch (error) {
    errors.push(error)
  } finally {
    try {
      serverStopped = await server.stop()
    } catch (error) {
      errors.push(error)
    }
  }

  if (errors.length > 0) {
    throw combineErrors('Disposable MongoDB cleanup failed', errors)
  }

  return { connectionClosed, serverStopped }
}

export async function createDatabaseTestResource(): Promise<DatabaseTestResource> {
  const databaseName = `careerforge_test_${randomUUID().replaceAll('-', '')}`
  const server = new MongoMemoryServer({
    binary: {
      version: TEST_DATABASE_MONGO_VERSION,
      checkMD5: true,
    },
    instance: {
      ip: '127.0.0.1',
      dbName: databaseName,
      storageEngine: 'wiredTiger',
      launchTimeout,
    },
  })

  let connection: Connection | undefined

  try {
    try {
      await withTestDatabaseBinaryConfiguration(false, () => server.start())
    } catch (error) {
      if (
        error instanceof Error &&
        /could not find an valid binary path/i.test(error.message)
      ) {
        throw new Error(
          `MongoDB ${TEST_DATABASE_MONGO_VERSION} is not prepared. Run npm run database:prepare from server/.`,
          { cause: error },
        )
      }
      throw error
    }

    const port = server.instanceInfo?.port
    if (port === undefined) {
      throw new Error('Disposable MongoDB did not report its allocated port')
    }

    const uri = server.getUri(databaseName)
    validateGeneratedUri(uri, databaseName, port)

    connection = mongoose.createConnection(uri, {
      autoCreate: false,
      autoIndex: false,
      connectTimeoutMS: serverSelectionTimeoutMS,
      serverSelectionTimeoutMS,
    })
    await connection.asPromise()

    let cleanupPromise:
      | Promise<DatabaseTestCleanupResult>
      | undefined

    return {
      connection,
      databaseName,
      port,
      cleanup() {
        cleanupPromise ??= closeResources(connection, server)
        return cleanupPromise
      },
    }
  } catch (error) {
    try {
      await closeResources(connection, server)
    } catch (cleanupError) {
      throw new AggregateError(
        [error, cleanupError],
        'Disposable MongoDB startup and cleanup failed',
      )
    }
    throw error
  }
}
