import { useEffect, useState } from 'react'

const endpoint = '/api/auth/reports'
const labels = { plan: 'Skill plan', review: 'AI review', interview: 'Interview notes' }
type Snapshot = { kind: keyof typeof labels; text: string }
type Report = Snapshot & { id: string; createdAt: string }
const options = { cache: 'no-store', credentials: 'same-origin', redirect: 'error' } as const

async function change(value: Snapshot | string) {
  const start = await fetch('/api/auth/csrf', options)
  if (!start.ok) throw Error()
  const token: unknown = (await start.json()).data?.csrfToken
  if (typeof token !== 'string') throw Error()
  const headers = { 'X-CSRF-Token': token }
  return typeof value === 'string'
    ? fetch(endpoint + '/' + encodeURIComponent(value), { ...options, method: 'DELETE', headers })
    : fetch(endpoint, { ...options, method: 'POST', headers: { ...headers,
      'Content-Type': 'application/json' }, body: JSON.stringify(value) })
}

export function SaveReport({ kind, text }: Snapshot) {
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  async function save() {
    if (busy || !window.confirm('Save this report to the demo database? It can include your answers or generated text. Use synthetic data only. Disk mode keeps it across restarts.')) return
    setBusy(true)
    setMessage('')
    try {
      const response = await change({ kind, text })
      if (response.status === 409) return setMessage('20 reports saved. Delete one first.')
      if (!response.ok) throw Error()
      setMessage('Snapshot saved')
      window.dispatchEvent(new Event('cf-reports-updated'))
    } catch {
      setMessage('Could not confirm save. Check saved reports before retrying.')
    } finally {
      setBusy(false)
    }
  }
  return <span className="cf-save">
    <button type="button" disabled={busy} onClick={() => void save()}>
      {busy ? 'Saving…' : 'Save ' + labels[kind].toLowerCase()}
    </button>
    <span role="status">{message}</span>
  </span>
}

export function SavedReports() {
  const [kind, setKind] = useState<Snapshot['kind'] | 'all'>('all')
  const [revision, setRevision] = useState(0)
  const [items, setItems] = useState<Report[]>([])
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    function refresh() { setRevision(n => n + 1) }
    window.addEventListener('cf-reports-updated', refresh)
    async function load() {
      try {
        setItems([])
        setStatus('Loading reports…')
        const response = await fetch(endpoint, { ...options, signal: controller.signal })
        if (!response.ok) throw Error()
        const data: Report[] = (await response.json()).data
        if (!Array.isArray(data) || controller.signal.aborted) return
        setItems(data)
        setStatus(data.length ? data.length + ' of 20 saved' : 'No reports saved yet.')
      } catch {
        if (!controller.signal.aborted) setStatus('Reports unavailable. Check your sign-in and try again.')
      }
    }
    void load()
    return () => {
      controller.abort()
      window.removeEventListener('cf-reports-updated', refresh)
    }
  }, [revision])

  async function remove(id: string) {
    if (busy || !window.confirm('Permanently delete this saved report?')) return
    setBusy(true)
    try {
      if (!(await change(id)).ok) throw Error()
      setRevision(n => n + 1)
    } catch {
      setStatus('Could not confirm deletion. Refresh the list.')
    } finally {
      setBusy(false)
    }
  }

  const visible = items.filter(item => kind === 'all' || item.kind === kind)
  return <section className="cf-history cf-panel">
      <div className="cf-row"><h2>Report library</h2>
        <button onClick={() => setRevision(n => n + 1)}>Refresh list</button></div>
      <p role="status">{status}</p>
      <div className="cf-filters">
        {(['all', 'plan', 'review', 'interview'] as const).map(key =>
          <button key={key} aria-pressed={key === kind} onClick={() => setKind(key)}>
            {key === 'all' ? 'All reports' : labels[key]}
          </button>)}
      </div>
      {items.length > 0 && !visible.length && <p>No reports in this category yet.</p>}
      {visible.map(item => <details key={item.id}>
        <summary>{labels[item.kind]} · {new Date(item.createdAt).toLocaleString()}</summary>
        <pre>{item.text}</pre>
        <div className="cf-row">
          <a download={'careerforge-' + item.kind + '.txt'}
            href={'data:text/plain;charset=utf-8,' + encodeURIComponent(new TextDecoder().decode(new TextEncoder().encode(item.text)))}>Download ↓</a>
          <button disabled={busy} onClick={() => void remove(item.id)}>Delete report</button>
        </div>
      </details>)}
  </section>
}
