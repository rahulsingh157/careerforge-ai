const mongoVersion = '8.0.40'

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

export async function withTestDatabaseBinaryConfiguration<T>(
  runtimeDownload: boolean,
  operation: () => Promise<T>,
): Promise<T> {
  const inheritedConfiguration = new Map<string, string | undefined>()

  for (const key of binaryConfigurationKeys) {
    inheritedConfiguration.set(key, process.env[key])
    delete process.env[key]
  }

  process.env.MONGOMS_VERSION = mongoVersion
  process.env.MONGOMS_RUNTIME_DOWNLOAD = String(runtimeDownload)
  process.env.MONGOMS_PREFER_GLOBAL_PATH = 'true'
  process.env.MONGOMS_USE_HTTP = 'false'
  process.env.MONGOMS_STRICT_SSL = 'true'
  process.env.MONGOMS_MD5_CHECK = 'true'
  process.env.MONGOMS_USE_ARCHIVE_NAME_FOR_BINARY_NAME = 'false'
  process.env.MONGOMS_DEBUG = 'false'

  try {
    return await operation()
  } finally {
    for (const key of binaryConfigurationKeys) {
      const inheritedValue = inheritedConfiguration.get(key)
      if (inheritedValue === undefined) {
        delete process.env[key]
      } else {
        process.env[key] = inheritedValue
      }
    }
  }
}

export { mongoVersion as TEST_DATABASE_MONGO_VERSION }
