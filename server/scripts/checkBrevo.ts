import { createBrevo } from '../src/modules/auth/brevo.js'

async function check() {
  const status = await createBrevo(process.env).checkSender()
  const messages = {
    active: 'Sender active. No email sent.',
    inactive: 'No active matching sender. Check the exact sender address and verification.',
    denied: 'Access denied. Check API key permissions and IP restrictions.',
    unavailable: 'Could not check sender. Check connectivity and try later.',
  }
  console.info(messages[status])
  if (status !== 'active') process.exitCode = 1
}

void check().catch(() => {
  console.error('Check BREVO_API_KEY and BREVO_SENDER_EMAIL in the current terminal.')
  process.exitCode = 1
})
