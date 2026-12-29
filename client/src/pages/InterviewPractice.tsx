import { SaveReport } from './SavedReports'
import { useEffect, useRef, useState } from 'react'

type Feedback = { observation: string; improvement: string; followUp: string }
type Round = Feedback & { question: string; answer: string }

export default function InterviewPractice({ first }: { first: string }) {
  const [history, setHistory] = useState<Round[]>([])
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const request = useRef<AbortController | null>(null)
  useEffect(() => () => { request.current?.abort() }, [])
  const last = history.at(-1)
  const question = last?.followUp ?? first
  const finished = history.length === 3
  const notes = history.map((entry, i) => [
    'Round ' + (i + 1), entry.question, 'My answer', entry.answer,
    'Feedback', entry.observation, 'Next improvement', entry.improvement,
  ].join('\n')).join('\n\n') + '\n\nNext question\n' + question

  async function send() {
    const answer = draft.trim()
    if (finished || request.current || answer.length < 10) return
    if (!window.confirm('Send this question, your answer and the round number to Google Gemini? Use synthetic or fully anonymized text only. Exclude personal and confidential details.')) return
    const controller = new AbortController()
    request.current = controller
    const timer = window.setTimeout(() => controller.abort(), 135000)
    const options = { signal: controller.signal, redirect: 'error' as const,
      cache: 'no-store' as const, credentials: 'same-origin' as const }
    setBusy(true)
    setNotice('Getting feedback…')
    try {
      const start = await fetch('/api/auth/csrf', options)
      if (!start.ok) throw Error()
      const csrf: unknown = (await start.json()).data?.csrfToken
      if (typeof csrf !== 'string') throw Error()
      const response = await fetch('/api/auth/interview-feedback', {
        ...options, method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
        body: JSON.stringify({ question, answer, round: history.length + 1, geminiConsent: true }),
      })
      if (response.status === 429) return setNotice('Please wait a minute before trying again.')
      if (response.status === 401 || response.status === 403) return setNotice('Session changed. Sign in again.')
      if (!response.ok) throw Error()
      const data: Feedback = (await response.json()).data
      if (!data || ![data.observation, data.improvement, data.followUp].every(
        value => typeof value === 'string' && value.trim().length > 0,
      )) throw Error()
      if (controller.signal.aborted) return
      setHistory(old => [...old, { ...data, question, answer }])
      setDraft('')
      setNotice('Feedback ready. Check technical claims before relying on them.')
    } catch {
      setNotice(controller.signal.aborted ? 'Stopped waiting. Sent requests cannot be recalled.' :
        'Feedback unavailable. Your answer is still here. Try again later.')
    } finally {
      window.clearTimeout(timer)
      request.current = null
      setBusy(false)
    }
  }

  function restart() {
    if (!window.confirm('Clear your interview answers and feedback? Download your notes first if needed.')) return
    setHistory([])
    setDraft('')
    setNotice('')
  }

  return (
    <section className="cf-interview" aria-labelledby="cf-coach">
      <div className="cf-row">
        <h3 id="cf-coach">{finished ? 'Interview complete' : 'Practice with Gemini'}</h3>
        <small>{history.length} / 3 ANSWERED</small>
      </div>
      <div className="cf-track" aria-hidden="true">
        {[1, 2, 3].map(step => <span key={step} data-done={step <= history.length} />)}
      </div>
      {history.map((entry, index) => (
        <details key={index} open={index === history.length - 1}>
          <summary>Round {index + 1} · Your answer and feedback</summary>
          <p><strong>{entry.question}</strong></p>
          <p className="cf-answer">{entry.answer}</p>
          <div className="cf-advice">
            <div><h3>What stood out</h3><p>{entry.observation}</p></div>
            <div><h3>How to improve</h3><p>{entry.improvement}</p></div>
          </div>
        </details>
      ))}
      <p role="status">{notice}</p>
      <small>{finished ? 'BONUS QUESTION' : 'QUESTION ' + (history.length + 1)}</small>
      <p className="cf-prompt">{question}</p>
      {!finished && <>
        <label htmlFor="cf-answer">Your answer</label>
        <textarea id="cf-answer" rows={5} maxLength={2000} disabled={busy}
          value={draft} onChange={e => setDraft(e.target.value)}
          placeholder="Explain your approach, one decision you made and what happened." />
        <div className="cf-row">
          <p className="cf-note">{draft.length}/2,000 characters · Minimum 10</p>
          {busy ? <button onClick={() => request.current?.abort()}>Cancel</button> :
            <button className="cf-go" disabled={draft.trim().length < 10} onClick={() => void send()}>
              Get feedback →
            </button>}
        </div>
      </>}
      <p className="cf-note">Only the current question, answer and round go to Gemini after confirmation. Refreshing, editing the source text or replacing the review clears this session.</p>
      {history.length > 0 && <div className="cf-row">
        <a href={'data:text/plain;charset=utf-8,' + encodeURIComponent(new TextDecoder().decode(new TextEncoder().encode(notes)))}
          download="careerforge-interview.txt">Download interview notes ↓</a>
        <SaveReport kind="interview" text={notes} />
        <button disabled={busy} onClick={restart}>Start over</button>
      </div>}
    </section>
  )
}
