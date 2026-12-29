import { useEffect, useState, type SyntheticEvent } from 'react'
import './careerforge-account.css'

type Page = 'register' | 'login' | 'verify-email' | 'dashboard'
type Action = Exclude<Page, 'dashboard'> | 'verify-email/resend' | 'logout' | 'logout-all'
type Reply = {
  data?: { csrfToken?: string; user?: { email: string; emailVerified: boolean } }
  error?: { code?: string }
}

const titles = {
  register: 'Create your account',
  login: 'Welcome back',
  'verify-email': 'Choose a password',
  dashboard: 'Your workspace',
}
const offline = 'Could not reach CareerForge. Check the API server and try again.'

async function api(path: string, init?: RequestInit): Promise<Reply> {
  const response = await fetch('/api/auth/' + path, {
    ...init, credentials: 'same-origin', cache: 'no-store',
    signal: AbortSignal.timeout(20000),
  })
  if (response.status === 204) return {}
  const result: Reply = await response.json()
  if (response.ok) return result
  if (response.status === 401) throw Error(path === 'me' ? 'Sign in to open your workspace.' : 'Invalid email or password.')
  if (response.status === 403) throw Error('Your session changed. Please try again.')
  if (response.status === 429) throw Error('Too many requests. Wait a minute before trying again.')
  if (response.status >= 500) throw Error('Account services are unavailable. Check the API server.')
  if (result.error?.code === 'INVALID_PASSWORD') throw Error('Choose a different password with 15 to 128 characters.')
  if (path === 'verify-email') throw Error('This link is invalid or expired. Request a new verification email.')
  throw Error('Check your email address and try again.')
}

async function submit(action: Action, body: Record<string, string>) {
  const csrf = (await api('csrf')).data?.csrfToken
  if (!csrf) throw Error(offline)
  return api(action, {
    method: 'POST',
    headers: { 'X-CSRF-Token': csrf, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

function message(error: unknown) {
  return error instanceof Error && error.name === 'Error' ? error.message : offline
}

export default function CareerForgeAccountPage({ page }: { page: Page }) {
  const [email, setEmail] = useState('')
  const [sent, setSent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [token, setToken] = useState(() => page === 'verify-email'
    ? new URLSearchParams(window.location.hash.slice(1)).get('token') ?? '' : '')
  const [verified, setVerified] = useState(false)
  const validLink = /^[a-f0-9]{64}$/.test(token)
  const dashboard = page === 'dashboard'
  useEffect(() => {
    if (page === 'verify-email') {
      window.history.replaceState(window.history.state, '', window.location.pathname)
    }
    if (page !== 'dashboard') return
    let active = true
    let version = 0
    function restore() {
      const request = ++version
      setEmail('')
      setError('')
      void api('me').then(({ data }) => {
        if (!active || request !== version) return
        if (!data?.user?.email || !data.user.emailVerified) throw Error('Sign in to open your workspace.')
        setEmail(data.user.email)
      }).catch((reason: unknown) => {
        if (active && request === version) setError(message(reason))
      })
    }
    const timer = window.setTimeout(restore, 0)
    window.addEventListener('pageshow', restore)
    window.addEventListener('focus', restore)
    return () => {
      window.clearTimeout(timer)
      active = false
      window.removeEventListener('pageshow', restore)
      window.removeEventListener('focus', restore)
    }
  }, [page])

  async function run(action: Action, body: Record<string, string>) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await submit(action, body)
      if (action === 'login') window.location.replace('/dashboard')
      else if (action === 'logout' || action === 'logout-all') window.location.replace('/login')
      else if (action === 'verify-email') {
        setVerified(true)
        setToken('')
      } else setSent(true)
    } catch (reason) {
      setError(message(reason))
    } finally {
      setBusy(false)
    }
  }

  function handle(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const password = String(new FormData(form).get('password') ?? '')
    if (page === 'register') void run('register', { email })
    if (page === 'login') void run('login', { email, password })
    if (page === 'verify-email') void run('verify-email', { token, password })
  }

  return (
    <section className="cf-account" aria-labelledby="cf-title">
      <div className="cf-card">
        <span className="cf-label"><span aria-hidden="true">✦</span> CareerForge AI</span>
        <h1 id="cf-title">{verified ? 'Email verified' : sent ? 'Check your inbox' : titles[page]}</h1>
        {dashboard ? (
          email ? <>
            <p>Signed in as <strong>{email}</strong></p>
            <div className="cf-actions">
              <button disabled={busy} onClick={() => void run('logout', {})}>Sign out</button>
              <button className="cf-quiet" disabled={busy} onClick={() => void run('logout-all', {})}>Sign out everywhere</button>
            </div>
          </> : error ? <a href="/login">Go to sign in</a> : <p role="status">Checking your session…</p>
        ) : verified ? <>
          <p>Your password is set. Sign in to open your workspace.</p>
          <a className="cf-primary" href="/login">Continue to sign in</a>
        </> : sent ? <>
          <p role="status">If eligible, you’ll receive a verification link at <strong>{email}</strong>. It expires in 24 hours.</p>
          <button disabled={busy} onClick={() => void run('verify-email/resend', { email })}>{busy ? 'Sending…' : 'Resend email'}</button>
          <button className="cf-quiet" disabled={busy} onClick={() => { setSent(false); setError('') }}>Use another address</button>
        </> : page === 'verify-email' && !validLink ? <>
          <p>Open the original link from your email, or request another one.</p>
          <a href="/register">Request a link</a>
        </> : <>
          <p>{page === 'register' ? 'Verify your email first. Then choose your password.' :
            page === 'login' ? 'Sign in to your CareerForge workspace.' : 'Use 15 to 128 characters. Spaces and Unicode are welcome.'}</p>
          <form onSubmit={handle} method="post">
            {page !== 'verify-email' && <label>Email address
              <input required type="text" inputMode="email" autoComplete="email" autoCapitalize="none"
                maxLength={1024} disabled={busy} value={email} onChange={event => setEmail(event.target.value)} />
            </label>}
            {page !== 'register' && <label>{page === 'login' ? 'Password' : 'New password'}
              <input required type="password" name="password" disabled={busy}
                autoComplete={page === 'login' ? 'current-password' : 'new-password'} />
            </label>}
            <button disabled={busy}>{busy ? 'Please wait…' : page === 'login' ? 'Sign in' :
              page === 'register' ? 'Email me a verification link' : 'Verify and set password'}</button>
          </form>
          {page === 'login' && <p>New here? <a href="/register">Create an account</a></p>}
          {page === 'register' && <p>Already registered? <a href="/login">Sign in</a></p>}
        </>}
        {error && <p className="cf-error" role="alert">{error}</p>}
      </div>
    </section>
  )
}
