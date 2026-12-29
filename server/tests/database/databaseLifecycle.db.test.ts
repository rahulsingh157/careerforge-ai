import mongoose from 'mongoose'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  createDatabaseTestResource,
  type DatabaseTestResource,
} from './databaseTestHelper.js'

interface LifecycleDocument {
  readonly _id: string
  readonly purpose: string
}

describe('disposable MongoDB lifecycle', () => {
  let resource: DatabaseTestResource | undefined

  beforeAll(async () => {
    resource = await createDatabaseTestResource()
  })

  afterAll(async () => {
    if (resource !== undefined) {
      const cleanupPromise = resource.cleanup()
      const concurrentCleanupPromise = resource.cleanup()
      expect(concurrentCleanupPromise).toBe(cleanupPromise)

      const cleanupResult = await cleanupPromise
      const repeatedCleanupResult = await resource.cleanup()
      expect(cleanupResult.connectionClosed).toBe(true)
      expect(cleanupResult.serverStopped).toBe(true)
      expect(repeatedCleanupResult).toEqual(cleanupResult)
      expect(resource.connection.readyState).toBe(0)
      expect(mongoose.connections).not.toContain(resource.connection)
    }
    expect(mongoose.connections).toContain(mongoose.connection)
    expect(mongoose.connection.readyState).toBe(0)
  }, 30_000)

  it('starts a ready dedicated connection to the generated database', async () => {
    expect(resource).toBeDefined()
    if (resource === undefined) {
      throw new Error('Disposable MongoDB test resource was not initialized')
    }

    expect(resource.connection.readyState).toBe(1)
    expect(mongoose.connections).toContain(resource.connection)
    expect(resource.connection.name).toBe(resource.databaseName)
    expect(resource.databaseName).toMatch(/^careerforge_test_[0-9a-f]{32}$/)
    expect(resource.connection.host).toBe('127.0.0.1')
    expect(resource.connection.port).toBe(resource.port)
    const connectionConfig: unknown = resource.connection.config
    if (typeof connectionConfig !== 'object' || connectionConfig === null) {
      throw new Error('Dedicated Mongoose connection configuration is unavailable')
    }
    expect(Reflect.get(connectionConfig, 'autoIndex')).toBe(false)
    expect(mongoose.connections).toContain(mongoose.connection)
    expect(mongoose.connection.readyState).toBe(0)
  })

  it('runs a successful ping against the disposable server', async () => {
    if (resource === undefined) {
      throw new Error('Disposable MongoDB test resource was not initialized')
    }

    const result = await resource.connection.db?.admin().command({ ping: 1 })
    expect(result?.ok).toBe(1)
  })

  it('runs the pinned MongoDB server version', async () => {
    if (resource === undefined) {
      throw new Error('Disposable MongoDB test resource was not initialized')
    }

    const buildInfo = await resource.connection.db?.admin().buildInfo()
    const version: unknown = buildInfo?.version
    expect(version).toBe('8.0.40')
  })

  it('leaves the application default connection disconnected', () => {
    expect(mongoose.connection.readyState).toBe(0)
  })

  it('writes and reads a harmless disposable document', async () => {
    if (resource === undefined) {
      throw new Error('Disposable MongoDB test resource was not initialized')
    }

    const collection =
      resource.connection.db?.collection<LifecycleDocument>('lifecycle_smoke')
    if (collection === undefined) {
      throw new Error('Disposable MongoDB database handle was not initialized')
    }

    const document: LifecycleDocument = {
      _id: 'lifecycle-smoke-document',
      purpose: 'database lifecycle verification',
    }
    await collection.insertOne(document)

    await expect(
      collection.findOne({ _id: document._id }),
    ).resolves.toEqual(document)
  })
})
