import type { Model } from 'mongoose'
import type { UserSchemaFields } from '../users/user.model.js'
import { normalizeEmail } from '../users/user.normalization.js'
import { createEnrollmentHandler, type EnrollmentHandler } from './enrollment.js'
import { verificationDigest } from './emailVerification.js'

type Settings = Readonly<Record<string, string | undefined>>
export type MailTransport = (url: string, init: RequestInit) => Promise<Response>

function invalidConfiguration(): never {
  throw new Error('Invalid development email configuration')
}

// Explicit development opt-in. The endpoint and sender are fixed. A token
// must never be redirected from the requested owner to a different mailbox.
export function createDevelopmentMailer(
  mode: string,
  origin: string,
  settings: Settings,
  transport: MailTransport = fetch,
) {
  const key = settings.RESEND_API_KEY
  const recipient = settings.CAREERFORGE_DEV_RECIPIENT
  if (mode !== 'development' || settings.CAREERFORGE_DEV_EMAIL !== 'resend' ||
      !key || !/^re_[A-Za-z0-9_-]{8,256}$/u.test(key) || !recipient) {
    return invalidConfiguration()
  }
  try {
    const url = new URL(origin)
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
    if (url.origin !== origin || !local ||
        !['http:', 'https:'].includes(url.protocol) ||
        normalizeEmail(recipient) !== recipient) invalidConfiguration()
  } catch {
    return invalidConfiguration()
  }

  async function send(email: string, token: string): Promise<void> {
    if (email !== recipient || !verificationDigest(token)) {
      throw new Error('Verification delivery refused')
    }
    const link = new URL('/verify-email', origin)
    link.hash = 'token=' + token
    try {
      const result = await transport('https://api.resend.com/emails', {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(8_000),
        headers: {
          Authorization: 'Bearer ' + key,
          'Content-Type': 'application/json',
          'User-Agent': 'CareerForge-Dev/1.0',
        },
        body: JSON.stringify({
          from: 'CareerForge AI <onboarding@resend.dev>',
          to: [email],
          subject: 'Verify your CareerForge AI email',
          text: [
            'Use this link to verify your email and choose a password.',
            link.href,
            'This link expires in 24 hours. Open it on your development computer.',
            'If you did not request this email, you can ignore it.',
          ].join('\n\n'),
        }),
      })
      if (!result.ok) {
        await result.body?.cancel()
        throw new Error()
      }
      const receipt: unknown = await result.json()
      if (!receipt || typeof receipt !== 'object' || !('id' in receipt) ||
          typeof receipt.id !== 'string' || receipt.id.length === 0) throw new Error()
    } catch {
      throw new Error('Verification delivery failed')
    }
  }

  return { accepts: (email: string) => email === recipient, send }
}

// Never enable in production. This bounded, best-effort handoff does not
// survive a process restart. Production needs durable delivery and retries.
export async function createDevelopmentEnrollment(
  users: Model<UserSchemaFields>,
  mode: string,
  origin: string,
  settings: Settings,
  onFailure: () => void,
  transport: MailTransport = fetch,
): Promise<EnrollmentHandler> {
  const mailer = createDevelopmentMailer(mode, origin, settings, transport)
  const enroll = await createEnrollmentHandler(users, async (email, token) => {
    // Do not make the public response wait for the provider.
    void mailer.send(email, token).catch(() => onFailure())
  }, onFailure)
  return async (action, email) => {
    if (mailer.accepts(email)) await enroll(action, email)
  }
}
