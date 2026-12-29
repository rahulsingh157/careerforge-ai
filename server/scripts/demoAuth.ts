// Synthetic demo only. Disk storage requires an explicit flag.
import { mkdir } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { createServer, type Server } from 'node:http'
import { randomBytes, randomUUID } from 'node:crypto'
import type { UserSchemaFields } from '../src/modules/users/user.model.js'
import mongoose, { type Connection } from 'mongoose'
import { MongoMemoryReplSet } from 'mongodb-memory-server-core'
import {
  TEST_DATABASE_MONGO_VERSION, withTestDatabaseBinaryConfiguration,
} from '../tests/database/testDatabaseBinary.js'

const origin = 'http://localhost:5173'
const inbox = 'http://127.0.0.1:5099'
const email = 'demo@example.com'
const persistent = process.argv.slice(2).includes('--persistent')
const dbPath = join(homedir(), '.careerforge-ai', 'demo-mongo')
const replica = new MongoMemoryReplSet({
  instanceOpts: persistent ? [{ dbPath, port: 27947 }] : [],
  binary: { version: TEST_DATABASE_MONGO_VERSION, checkMD5: true },
  replSet: { count: 1, ip: '127.0.0.1', storageEngine: 'wiredTiger', name: 'cfDemo' },
})
let connection: Connection | undefined
let latest: string | undefined
let stage = 'development configuration'
const servers: Server[] = []
async function listen(server: Server, port: number, host: string) {
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, host, () => {
      servers.push(server)
      resolve()
    })
  })
}
async function main() {
  if (process.env.NODE_ENV === 'production') throw new Error()
  process.env.NODE_ENV = 'development'
  const secret = randomBytes(32).toString('hex')
  process.env.SESSION_SECRET = secret
  process.env.CORS_ORIGIN = origin
  if (persistent) {
    stage = 'preparing the local demo directory'
    await mkdir(dbPath, { recursive: true, mode: 0o700 })
  }
  const name = persistent ? 'careerforge_demo' : 'careerforge_test_' + randomUUID().replaceAll('-', '')
  stage = 'starting the cached MongoDB replica set'
  await withTestDatabaseBinaryConfiguration(false, () => replica.start())
  stage = 'connecting to demo MongoDB'
  const uri = replica.getUri(name)
  const prefix = /^mongodb:\/\/127\.0\.0\.1:([0-9]+)\//u.exec(uri)
  if (!prefix || uri.split('?')[0] !== prefix[0] + name) throw new Error()
  process.env.MONGODB_URI = prefix[0] + name
  connection = mongoose.createConnection(prefix[0] + name, {
    replicaSet: 'cfDemo', directConnection: true, autoCreate: false, autoIndex: false,
    serverSelectionTimeoutMS: 10_000,
  })
  await connection.asPromise()
  const db = connection.db
  if (!db) throw new Error()
  stage = 'loading the app and environment'
  const { createApp } = await import('../src/app.js')
  const { parseAuthConfig } = await import('../src/config/auth.js')
  const { User } = await import('../src/modules/users/user.model.js')
  const { createMongoSessionStore } = await import('../src/modules/auth/session.js')
  const { createEnrollmentHandler } = await import('../src/modules/auth/enrollment.js')
  const { createAuthTokenIndexes } = await import('../src/modules/auth/emailVerification.js')
  const { createActivationHandler } = await import('../src/modules/auth/activation.js')
  const { createAccountService } = await import('../src/modules/auth/account.js')
  const { PasswordBlocklist } = await import('../src/modules/auth/password.blocklist.js')
  const { createReports } = await import('../src/modules/auth/reports.js')
  stage = 'creating demo database indexes'
  if (!await db.listCollections({ name: 'demo_users' }).hasNext()) {
    await connection.createCollection('demo_users')
  }
  const users = connection.model<UserSchemaFields>(
    'LocalDemoUser', User.schema, 'demo_users',
  )
  await users.createIndexes()
  await createAuthTokenIndexes(db)
  stage = 'validating session settings'
  const authConfig = parseAuthConfig({
    NODE_ENV: 'development', SESSION_SECRET: secret,
  })
  stage = 'initializing enrollment and sign-in'
  const list = new PasswordBlocklist(['passwordpassword', '123456789012345'])
  const enroll = await createEnrollmentHandler(users, async (address, token) => {
    if (address === email) latest = token
  }, () => console.error('Demo inbox unavailable'))
  const app = createApp({
    authConfig, corsOrigin: origin,
    sessionStore: createMongoSessionStore(authConfig, connection),
    enrollment: async (action, address) => {
      if (address === email) await enroll(action, address)
    },
    activation: createActivationHandler(users, list, email),
    accounts: { ...await createAccountService(users, email, list), reports: createReports(db) },
  })
  stage = 'opening inbox on 127.0.0.1 port 5099'
  await listen(createServer((req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Referrer-Policy', 'same-origin')
    res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'; base-uri 'none'")
    if (req.headers.host !== '127.0.0.1:5099' || req.url !== '/') {
      res.writeHead(404).end()
      return
    }
    if (req.method === 'POST' && req.headers.origin === inbox && latest) {
      res.writeHead(303, { Location: origin + '/verify-email#token=' + latest }).end()
      return
    }
    res.setHeader('Content-Type', 'text/html; charset=utf-8')
    res.end('<!doctype html><title>CareerForge test inbox</title><h1>Demo inbox</h1>' +
      (latest ? '<form method="post"><button>Open verification for demo@example.com</button></form>'
        : '<p>Register demo@example.com first, then refresh this page.</p>'))
  }), 5099, '127.0.0.1')
  stage = 'opening API on localhost port 5000'
  await listen(createServer(app), 5000, 'localhost')
  console.info(persistent ? 'Local disk demo ready. Synthetic data only.' :
    'Disposable demo ready. Use only synthetic credentials.')
  console.info(origin + '/register  |  ' + email + '  |  Inbox ' + inbox)
  await new Promise<void>((resolve) => {
    process.once('SIGINT', () => resolve())
    process.once('SIGTERM', () => resolve())
  })
}

try {
  await main()
} catch (error) {
  const code = error instanceof Error && 'code' in error ? error.code : undefined
  const hint = code === 'EADDRINUSE' ? 'Port already in use.'
    : code === 'EACCES' ? 'Access denied.'
    : code === 'ERR_MODULE_NOT_FOUND' ? 'Module missing.'
    : 'Startup failed.'
  console.error('Demo stopped while ' + stage + '. ' + hint)
  process.exitCode = 1
} finally {
  latest = undefined
  for (const server of servers) {
    server.close()
    server.closeAllConnections()
  }
  try {
    await connection?.destroy()
  } finally {
    if (persistent) await replica.stop({ doCleanup: false, force: false })
    else await replica.stop()
  }
}
