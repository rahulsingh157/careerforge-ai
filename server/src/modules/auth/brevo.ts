import { pilotOrigin } from './pilot.js'
import { verificationDigest } from './emailVerification.js'
import { normalizeEmail } from '../users/user.normalization.js'
import type { VerificationDelivery } from './enrollment.js'

type Settings = Readonly<Record<string, string | undefined>>
type Transport = (url: string, init: RequestInit) => Promise<Response>

function address(value: string | undefined) {
  try {
    if (value && normalizeEmail(value) === value) return value
  } catch {
    // Discard input and validation details.
  }
  throw new Error('Invalid mail address')
}

export function createBrevo(settings: Settings, transport: Transport = fetch) {
  const key = settings.BREVO_API_KEY
  const sender = address(settings.BREVO_SENDER_EMAIL)
  if (!key || !/^[!-~]{16,512}$/u.test(key)) throw new Error('Invalid mail configuration')
  const headers = { 'api-key': key, accept: 'application/json' }

  async function checkSender(): Promise<'active' | 'inactive' | 'denied' | 'unavailable'> {
    try {
      const response = await transport('https://api.brevo.com/v3/senders', {
        method: 'GET', headers, redirect: 'error', signal: AbortSignal.timeout(8000),
      })
      if (!response.ok) {
        await response.body?.cancel()
        return [401, 403].includes(response.status) ? 'denied' : 'unavailable'
      }
      const data: unknown = await response.json()
      if (!data || typeof data !== 'object' || !('senders' in data) ||
          !Array.isArray(data.senders)) return 'unavailable'
      return data.senders.some((item: unknown) => item && typeof item === 'object' &&
        'email' in item && item.email === sender && 'active' in item && item.active === true)
        ? 'active' : 'inactive'
    } catch {
      return 'unavailable'
    }
  }

  // This factory is for the full app only. Never direct tokens to a request-provided host.
  function verificationDelivery(origin: string): VerificationDelivery {
    const expected = settings.NODE_ENV === 'production'
      ? pilotOrigin(settings)
      : 'https://careerforge-rahul.netlify.app'
    if (origin !== expected) {
      throw new Error('Invalid verification origin')
    }
    return async (email, token) => {
      const recipient = address(email)
      if (!verificationDigest(token)) throw new Error('Invalid verification link')
      const link = origin + '/verify-email#token=' + token
      try {
        const response = await transport('https://api.brevo.com/v3/smtp/email', {
          method: 'POST', headers: { ...headers, 'content-type': 'application/json' },
          signal: AbortSignal.timeout(8000), redirect: 'error',
          body: JSON.stringify({
            sender: { email: sender, name: 'CareerForge AI' },
            to: [{ email: recipient }],
            subject: 'Verify your CareerForge AI email',
            textContent: [
              'Use this link to verify your email and choose a password.',
              link,
              'The link expires in 24 hours. Do not share it.',
              'If you did not request this, ignore this email.',
            ].join('\n\n'),
          }),
        })
        if (response.status !== 201) {
          await response.body?.cancel()
          throw new Error()
        }
        const receipt: unknown = await response.json()
        if (!receipt || typeof receipt !== 'object' || !('messageId' in receipt) ||
            typeof receipt.messageId !== 'string' || !receipt.messageId.trim()) throw new Error()
      } catch {
        throw new Error('Verification delivery failed')
      }
    }
  }
  return { checkSender, verificationDelivery }
}
