import { SaveReport } from './SavedReports'
import InterviewPractice from './InterviewPractice'
import { useEffect, useRef, useState } from 'react'

const labels = {
  strength: 'Relevant experience',
  gap: 'Evidence to add',
  edit: 'Suggested bullet',
  question: 'Interview question',
}
type Review = Record<keyof typeof labels, string>
const fields = Object.keys(labels) as (keyof Review)[]

export default function LocalReview({
  job, resume, view, show,
}: { job: string; resume: string; view: string; show: (next: 'review' | 'practice') => void }) {
  const [review, setReview] = useState<Review | null>(null)
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const active = useRef<AbortController | null>(null)
  useEffect(() => () => { active.current?.abort() }, [])
  const invalid = job.trim().length < 2 || job.trim().length > 4000 ||
    resume.trim().length < 30 || resume.trim().length > 8000

  async function run() {
    if (invalid || active.current) return
    if (!window.confirm(
      'Send the job and resume text to Google Gemini? Only continue with synthetic or fully anonymized text. Google may use free-tier input for product improvement. Confirm both fields contain no personal, sensitive or confidential information.',
    )) return
    const controller = new AbortController()
    active.current = controller
    const timer = window.setTimeout(() => controller.abort(), 135000)
    const options = { signal: controller.signal, cache: 'no-store' as const, redirect: 'error' as const }
    setBusy(true)
    setStatus('Waiting for Gemini…')
    try {
      const start = await fetch('/api/auth/csrf', options)
      if (!start.ok) throw Error()
      const token: unknown = (await start.json()).data?.csrfToken
      if (typeof token !== 'string') throw Error()
      const response = await fetch('/api/auth/resume-review', {
        ...options, method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': token },
        body: JSON.stringify({ geminiConsent: true, job: job.trim(), resume: resume.trim() }),
      })
      if (response.status === 401 || response.status === 403) {
        setStatus('Session changed. Sign in again and retry.')
      } else if (response.status === 429) {
        setStatus('Review busy. Try again in a minute.')
      } else if (!response.ok) {
        setStatus('Review unavailable. Check the server API key, network and Gemini quota.')
      } else {
        const data: Review = (await response.json()).data
        if (!data || fields.some(key => typeof data[key] !== 'string')) throw Error()
        setReview(data)
        setStatus('Check all suggestions against your actual experience before using them.')
      }
    } catch {
      setStatus(controller.signal.aborted ? 'Stopped waiting. A sent request cannot be recalled.' : 'Check your local API connection and retry.')
    } finally {
      window.clearTimeout(timer)
      active.current = null
      setBusy(false)
    }
  }

  return (
    <>
    <section hidden={view !== 'review'} className="cf-panel cf-review">
      <div className="cf-row">
        <h2>AI resume review</h2>
        {busy ? <button onClick={() => active.current?.abort()}>Cancel</button> :
          <button className="cf-go" disabled={invalid} onClick={() => void run()}>
            {review ? 'Review again' : 'Review with Gemini'}
          </button>}
      </div>
      <p className="cf-note">Optional cloud review · Both text fields go to Google Gemini after confirmation. Use synthetic or fully anonymized examples only. The PDF file stays in your browser.</p>
      {invalid && <p>Use 2–4,000 characters for the job and 30–8,000 for the resume.</p>}
      <p role="status">{status}</p>
      {review && <>
        <div className="cf-advice">
          {fields.map(key => <div key={key}><h3>{labels[key]}</h3><p>{review[key]}</p></div>)}
        </div>
        <a download="careerforge-review.txt" href={'data:text/plain;charset=utf-8,' +
          encodeURIComponent(fields.map(key => labels[key] + '\n' + review[key]).join('\n\n'))}>
          Download AI review ↓
        </a>
        <SaveReport kind="review" text={fields.map(key => labels[key] + '\n' + review[key]).join('\n\n')} />
        <div><button onClick={() => show('practice')}>Practice interview questions →</button></div>
      </>}
    </section>
    <section hidden={view !== 'practice'} className="cf-panel cf-review">
      {review ? <InterviewPractice key={review.question} first={review.question} /> : <>
        <h2>Personalized mock interview</h2>
        <p>Generate an AI review first. Its interview question starts your first round.</p>
        <button className="cf-go" onClick={() => show('review')}>Open AI review →</button>
      </>}
    </section>
    </>
  )
}
