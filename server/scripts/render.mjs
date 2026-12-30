// Run from server/. Check mode validates build files and config without starting the app.
import { existsSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { resolve, dirname } from 'node:path'
import { pathToFileURL } from 'node:url'

const check = process.argv[2] === '--check'
const env = process.env
let stage = 'checking build output'
try {
  const entry = ['dist/server.js', 'dist/src/server.js'].find(path => existsSync(path))
  if (!entry || !existsSync('../client/dist/index.html')) throw Error()
  stage = 'checking environment'
  if (check) {
    Object.assign(env, {
      NODE_ENV: 'production', PORT: '10000', SESSION_SECRET: randomBytes(32).toString('hex'),
      RENDER_EXTERNAL_URL: 'https://careerforge-check.onrender.com',
      MONGODB_URI: 'mongodb+srv://fixture:synthetic@cluster.example.com/careerforge_pilot',
      CAREERFORGE_INVITED_EMAILS: 'pilot@example.com', CAREERFORGE_PILOT: 'invited',
      BREVO_API_KEY: 'synthetic-test-key', BREVO_SENDER_EMAIL: 'sender@example.com',
    })
    delete env.CAREERFORGE_DEV_EMAIL
    delete env.CAREERFORGE_DEV_RECIPIENT
  }
  if (!env.RENDER_EXTERNAL_URL || env.CAREERFORGE_PILOT !== 'invited') throw Error()
  env.CORS_ORIGIN = env.RENDER_EXTERNAL_URL
  if (!/^mongodb\+srv:\/\/[^/]+\/careerforge_pilot(?:\?|$)/u.test(env.MONGODB_URI ?? '')) throw Error()
  const load = name => import(pathToFileURL(resolve(dirname(entry), name)).href)
  const { pilotOrigin, invitedAddresses } = await load('modules/auth/pilot.js')
  const origin = pilotOrigin(env)
  invitedAddresses(env.CAREERFORGE_INVITED_EMAILS)
  stage = 'validating mail configuration'
  const { createBrevo } = await load('modules/auth/brevo.js')
  createBrevo(env).verificationDelivery(origin)
  stage = 'validating server configuration'
  if (check) {
    const { parseEnvironment } = await load('config/env.js')
    parseEnvironment(env, { requireMongoUri: true })
    await load('modules/auth/hosted.js')
    console.info('Pilot build and synthetic configuration OK. No server started.')
  } else {
    stage = 'starting hosted pilot'
    const { runHostedServer } = await load('server.js')
    await runHostedServer()
  }
} catch {
  console.error('Pilot stopped while ' + stage + '. Check the setup guide.')
  process.exitCode = 1
}
