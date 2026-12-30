import { access } from 'node:fs/promises'
import { resolve } from 'node:path'
import { User } from '../users/user.model.js'
import { createAuthTokenIndexes } from './emailVerification.js'
import { createMultiUserServices } from './multiUser.js'
import { invitedAddresses, pilotOrigin, restrictPilot } from './pilot.js'
import type { PasswordBlocklist } from './password.blocklist.js'

export async function hostedPilot(origin: string, list: PasswordBlocklist, onFailure: () => void) {
  const db = User.db.db
  if (pilotOrigin(process.env) !== origin || !db || db.databaseName !== 'careerforge_pilot') {
    throw Error('Pilot database or origin mismatch')
  }
  const allowed = invitedAddresses(process.env.CAREERFORGE_INVITED_EMAILS)
  const directory = resolve('../client/dist')
  await access(resolve(directory, 'index.html'))
  await User.createIndexes()
  await createAuthTokenIndexes(db)
  const services = await createMultiUserServices(User, list, origin, process.env,
    onFailure, undefined, allowed)
  return {
    ...restrictPilot(services, allowed),
    activation: services.activation,
    pilotDirectory: directory,
  }
}
