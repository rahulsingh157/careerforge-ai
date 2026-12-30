import type { Model } from 'mongoose'
import type { UserSchemaFields } from '../users/user.model.js'
import type { PasswordBlocklist } from './password.blocklist.js'
import { createAccountService } from './account.js'
import { multiUser } from './accountMode.js'
import { createActivationHandler } from './activation.js'
import { createBrevo } from './brevo.js'
import { createEnrollmentHandler } from './enrollment.js'
import { createReports } from './reports.js'

// Call after index provisioning. No automatic startup or development fallback.
export async function createMultiUserServices(
  users: Model<UserSchemaFields>,
  list: PasswordBlocklist,
  origin: string,
  settings: Readonly<Record<string, string | undefined>>,
  onFailure: () => void,
  transport?: (url: string, init: RequestInit) => Promise<Response>,
  allows?: (email: string) => boolean,
) {
  const db = users.db.db
  if (!db) throw new Error('Account database unavailable')
  const deliver = createBrevo(settings, transport).verificationDelivery(origin)
  // Bound outstanding handoffs and keep provider latency out of public responses.
  // This is best effort. A process restart can interrupt an in-flight delivery.
  let pending = 0
  const enrollment = await createEnrollmentHandler(users, async (email, token) => {
    if (pending >= 4) throw new Error('Delivery busy')
    pending++
    void deliver(email, token).catch(() => onFailure()).finally(() => { pending-- })
  }, onFailure, multiUser)
  const activation = createActivationHandler(users, list, multiUser, allows)
  const accounts = await createAccountService(users, multiUser, list)
  return { enrollment, activation, accounts: { ...accounts, reports: createReports(db) } }
}
