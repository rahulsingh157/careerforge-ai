import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  TEST_DATABASE_MONGO_VERSION,
  withTestDatabaseBinaryConfiguration,
} from '../../tests/database/testDatabaseBinary.js'

const binaryConfigurationKeys = [
  'MONGOMS_VERSION',
  'MONGOMS_RUNTIME_DOWNLOAD',
  'MONGOMS_SYSTEM_BINARY',
  'MONGOMS_DOWNLOAD_URL',
  'MONGOMS_DOWNLOAD_MIRROR',
  'MONGOMS_DOWNLOAD_DIR',
  'MONGOMS_ARCHIVE_NAME',
  'MONGOMS_ARCH',
  'MONGOMS_PLATFORM',
  'MONGOMS_DISTRO',
  'MONGOMS_PREFER_GLOBAL_PATH',
  'MONGOMS_USE_HTTP',
  'MONGOMS_STRICT_SSL',
  'MONGOMS_MD5_CHECK',
  'MONGOMS_USE_ARCHIVE_NAME_FOR_BINARY_NAME',
  'MONGOMS_DEBUG',
] as const

const unrelatedEnvironmentKey = 'CAREERFORGE_DATABASE_TEST_UNRELATED'
let originalEnvironment = new Map<string, string | undefined>()

beforeEach(() => {
  originalEnvironment = new Map()
  for (const key of [...binaryConfigurationKeys, unrelatedEnvironmentKey]) {
    originalEnvironment.set(key, process.env[key])
    delete process.env[key]
  }
  process.env[unrelatedEnvironmentKey] = 'preserve-this-value'
})

afterEach(() => {
  for (const [key, value] of originalEnvironment) {
    if (value === undefined) {
      delete process.env[key]
    } else {
      process.env[key] = value
    }
  }
})

describe('test database binary configuration', () => {
  it.each([false, true])(
    'pins the binary and isolates inherited settings with runtime download %s',
    async (runtimeDownload) => {
      process.env.MONGOMS_VERSION = '7.0.0'
      process.env.MONGOMS_RUNTIME_DOWNLOAD = String(!runtimeDownload)
      process.env.MONGOMS_SYSTEM_BINARY = 'synthetic-system-mongod'
      process.env.MONGOMS_DOWNLOAD_URL = 'https://synthetic.invalid/mongod.tgz'
      process.env.MONGOMS_DOWNLOAD_MIRROR = 'https://synthetic.invalid'

      await withTestDatabaseBinaryConfiguration(runtimeDownload, async () => {
        expect(process.env.MONGOMS_VERSION).toBe('8.0.40')
        expect(TEST_DATABASE_MONGO_VERSION).toBe('8.0.40')
        expect(process.env.MONGOMS_RUNTIME_DOWNLOAD).toBe(
          String(runtimeDownload),
        )
        expect(process.env.MONGOMS_SYSTEM_BINARY).toBeUndefined()
        expect(process.env.MONGOMS_DOWNLOAD_URL).toBeUndefined()
        expect(process.env.MONGOMS_DOWNLOAD_MIRROR).toBeUndefined()
        expect(process.env.MONGOMS_PREFER_GLOBAL_PATH).toBe('true')
        expect(process.env.MONGOMS_USE_HTTP).toBe('false')
        expect(process.env.MONGOMS_STRICT_SSL).toBe('true')
        expect(process.env.MONGOMS_MD5_CHECK).toBe('true')
        expect(process.env.MONGOMS_DEBUG).toBe('false')
        expect(process.env[unrelatedEnvironmentKey]).toBe(
          'preserve-this-value',
        )
      })

      expect(process.env.MONGOMS_VERSION).toBe('7.0.0')
      expect(process.env.MONGOMS_RUNTIME_DOWNLOAD).toBe(
        String(!runtimeDownload),
      )
      expect(process.env.MONGOMS_SYSTEM_BINARY).toBe('synthetic-system-mongod')
      expect(process.env.MONGOMS_DOWNLOAD_URL).toBe(
        'https://synthetic.invalid/mongod.tgz',
      )
      expect(process.env.MONGOMS_DOWNLOAD_MIRROR).toBe(
        'https://synthetic.invalid',
      )
      expect(process.env[unrelatedEnvironmentKey]).toBe(
        'preserve-this-value',
      )
    },
  )

  it('restores absent configuration keys after successful execution', async () => {
    await withTestDatabaseBinaryConfiguration(false, async () => {
      expect(process.env.MONGOMS_VERSION).toBe('8.0.40')
      expect(process.env.MONGOMS_RUNTIME_DOWNLOAD).toBe('false')
    })

    for (const key of binaryConfigurationKeys) {
      expect(process.env[key]).toBeUndefined()
    }
  })

  it('restores inherited configuration after a synchronous throw', async () => {
    const operationError = new Error('synthetic synchronous failure')
    process.env.MONGOMS_SYSTEM_BINARY = 'synthetic-before-throw'

    await expect(
      withTestDatabaseBinaryConfiguration(false, () => {
        throw operationError
      }),
    ).rejects.toBe(operationError)

    expect(process.env.MONGOMS_SYSTEM_BINARY).toBe('synthetic-before-throw')
    expect(process.env.MONGOMS_VERSION).toBeUndefined()
    expect(process.env.MONGOMS_RUNTIME_DOWNLOAD).toBeUndefined()
  })

  it('restores absent configuration after an asynchronous rejection', async () => {
    const operationError = new Error('synthetic asynchronous failure')
    process.env.MONGOMS_DOWNLOAD_DIR = 'synthetic-inherited-cache'

    await expect(
      withTestDatabaseBinaryConfiguration(true, async () => {
        throw operationError
      }),
    ).rejects.toBe(operationError)

    for (const key of binaryConfigurationKeys) {
      if (key === 'MONGOMS_DOWNLOAD_DIR') {
        expect(process.env[key]).toBe('synthetic-inherited-cache')
      } else {
        expect(process.env[key]).toBeUndefined()
      }
    }
    expect(process.env[unrelatedEnvironmentKey]).toBe(
      'preserve-this-value',
    )
  })
})
