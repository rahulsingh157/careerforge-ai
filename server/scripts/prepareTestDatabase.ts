import { MongoBinary } from 'mongodb-memory-server-core'
import {
  TEST_DATABASE_MONGO_VERSION,
  withTestDatabaseBinaryConfiguration,
} from '../tests/database/testDatabaseBinary.js'

async function prepareTestDatabase(): Promise<void> {
  try {
    await withTestDatabaseBinaryConfiguration(true, () =>
      MongoBinary.getPath({
        version: TEST_DATABASE_MONGO_VERSION,
        checkMD5: true,
      }),
    )
    console.info(
      `MongoDB ${TEST_DATABASE_MONGO_VERSION} test binary is prepared in the shared cache.`,
    )
  } catch (error) {
    const failureType = error instanceof Error ? error.name : 'UnknownError'
    console.error(
      `MongoDB ${TEST_DATABASE_MONGO_VERSION} test binary preparation failed (${failureType}).`,
    )
    console.error(
      'Check network access to the official MongoDB download source and retry npm run database:prepare.',
    )
    process.exitCode = 1
  }
}

await prepareTestDatabase()
