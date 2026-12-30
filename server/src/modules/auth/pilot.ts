import { normalizeEmail } from '../users/user.normalization.js'
import type { AccountService } from './account.js'
import type { EnrollmentHandler } from './enrollment.js'

type Settings = Readonly<Record<string, string | undefined>>

export function pilotOrigin(settings: Settings) {
  const origin = settings.RENDER_EXTERNAL_URL
  if (settings.NODE_ENV !== 'production' || settings.CAREERFORGE_PILOT !== 'invited' ||
      !origin || !/^https:\/\/[a-z0-9][a-z0-9-]*\.onrender\.com$/u.test(origin) ||
      origin !== settings.CORS_ORIGIN || settings.CAREERFORGE_DEV_EMAIL ||
      settings.CAREERFORGE_DEV_RECIPIENT) {
    throw new Error('Invalid pilot configuration')
  }
  return origin
}

export function invitedAddresses(value: string | undefined) {
  const addresses = (value ?? '').split(',').map(item => item.trim())
  if (addresses.length > 10 || addresses.some(item => !item)) throw Error('Invalid pilot invitations')
  const allowed = new Set(addresses.map(item => normalizeEmail(item)))
  return (email: string) => {
    try {
      return allowed.has(normalizeEmail(email))
    } catch {
      return false
    }
  }
}

export function restrictPilot(
  services: { accounts: AccountService; enrollment: EnrollmentHandler },
  allowed: (email: string) => boolean,
) {
  const { accounts } = services
  const enrollment: EnrollmentHandler = async (action, email) => {
    if (allowed(email)) await services.enrollment(action, email)
  }
  const restricted: AccountService = {
    ...accounts,
    async login(email, password) {
      const result = await accounts.login(email, password)
      if (result && result !== 'busy' && !allowed(result.user.email)) return null
      return result
    },
    async current(principal) {
      const user = await accounts.current(principal)
      return user && allowed(user.email) ? user : null
    },
  }
  return { accounts: restricted, enrollment }
}
