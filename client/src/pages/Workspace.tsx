import { SavedReports, SaveReport } from './SavedReports'
import { useRef, useState } from 'react'
import { compareSkills } from './roleSkills'
import LocalReview from './LocalReview'
import './workspace.css'

type Props = {
  email: string
  busy: boolean
  error: string
  onLogout: (all: boolean) => void
}

const example = {
  job: 'Frontend intern building accessible React interfaces using TypeScript, CSS and REST APIs. We use Git and Vitest.',
  resume: 'Built a React product search with JavaScript, responsive CSS and REST APIs. Tracked changes with Git.',
}

export default function Workspace({ email, busy, error, onLogout }: Props) {
  const picker = useRef<HTMLInputElement>(null)
  const [reading, setReading] = useState(false)
  const [notice, setNotice] = useState('')
  const [job, setJob] = useState('')
  const [resume, setResume] = useState('')
  const [result, setResult] = useState<ReturnType<typeof compareSkills> | null>(null)
  const [question, setQuestion] = useState(0)
  const [done, setDone] = useState<number[]>([])
  function update(nextJob: string, nextResume: string) {
    setNotice('')
    setJob(nextJob)
    setResume(nextResume)
    setResult(null)
    setDone([])
    setQuestion(0)
  }
  async function importPdf(file: File) {
    if (reading) return
    if (resume.trim() && !window.confirm('Replace the current resume text if the PDF is readable?')) return
    setReading(true)
    setNotice('Reading PDF in your browser…')
    const fallback = 'Could not read this PDF. Try another file or paste your resume.'
    try {
      const { extractResume, ImportProblem } = await import('./resumePdf')
      try {
        const text = await extractResume(file)
        update(job, text)
        setNotice('PDF imported. Check the text order and spacing before comparing.')
      } catch (reason) {
        setNotice(reason instanceof ImportProblem ? reason.message : fallback)
      }
    } catch {
      setNotice(fallback)
    } finally {
      setReading(false)
    }
  }
  const ready = Boolean(job.trim() && resume.trim())
  const skill = result?.matched[0]
  const gap = result?.missing[0]
  const tasks = [
    skill ? 'Add a concrete project result showing how you used ' + skill + '.' : 'Connect a project to one responsibility in this posting.',
    gap ? 'Check whether you have evidence for ' + gap + '. If new to it, plan a small project.' : 'Check each listed skill against the role requirements.',
    'Practice a 60-second explanation of a technical trade-off.',
  ]
  const questions = [
    skill ? 'Where did you use ' + skill + ', and why was it a good fit?' : 'Which project best shows your fit for this role?',
    gap ? 'How would you learn and test ' + gap + ' in your first week?' : 'How would you test your most important feature?',
    'Tell me about a bug you fixed. How did you know the fix worked?',
  ]
  const report = result && result.percent !== null ? [
    'CareerForge AI | Skill comparison',
    result.preset ? result.preset + ' example skill list' : 'Skills from job description',
    'Keyword coverage: ' + result.percent + '%',
    'Found in both: ' + (result.matched.join(', ') || 'None'),
    'Not found in resume: ' + (result.missing.join(', ') || 'None'),
    '', 'Action plan', ...tasks.map((task, i) => (done.includes(i) ? '[x] ' : '[ ] ') + task),
    '', 'Practice questions', ...questions,
  ].join('\n') : ''

  return (
    <div className="cf-work">
      <div className="cf-shell">
        <div className="cf-who">
          <span><b aria-hidden="true">{email.slice(0, 1).toUpperCase()}</b>{email}</span>
          <div>
            <button disabled={busy} onClick={() => onLogout(false)}>Sign out</button>
            <button disabled={busy} onClick={() => onLogout(true)}>Sign out everywhere</button>
          </div>
        </div>
        {error && <p role="alert">{error}</p>}
        <SavedReports />
        <div className="cf-intro">
          <div><small>CAREER WORKSPACE</small>
            <h1>Tailor your resume</h1>
            <p>Compare your experience with a job posting, then plan your next edit.</p>
          </div>
          <span>Local keyword check</span>
        </div>
        <div className="cf-columns">
          <section className="cf-panel">
            <div className="cf-row"><h2>Compare skills</h2>
              <button onClick={() => update('', '')} disabled={reading || (!job && !resume && !notice)}>Clear</button>
            </div>
            <label htmlFor="cf-job">Job description or role title</label>
            <textarea disabled={reading} id="cf-job" rows={6} maxLength={30000} value={job} spellCheck={false}
              placeholder="Paste the full job description or enter “frontend developer”…"
              onChange={e => update(e.target.value, resume)} />
            <div className="cf-row cf-import">
              <label htmlFor="cf-resume">Resume text</label>
              <input ref={picker} type="file" hidden accept=".pdf,application/pdf"
                onChange={event => {
                  const file = event.currentTarget.files?.[0]
                  event.currentTarget.value = ''
                  if (file) void importPdf(file)
                }} />
              <button type="button" disabled={reading} onClick={() => picker.current?.click()}>
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                  <path d="M12 16V3m-5 5 5-5 5 5M4 15v5h16v-5" />
                </svg>
                {reading ? 'Reading…' : 'Import PDF'}
              </button>
            </div>
            <div className="cf-file-status" role="status">{notice}</div>
            <textarea disabled={reading} id="cf-resume" rows={8} maxLength={30000} value={resume} spellCheck={false}
              placeholder="Paste your skills, projects and experience. Leave out contact details."
              onChange={e => update(job, e.target.value)} />
            <p className="cf-note">Text-only PDFs up to 5 MB and 10 pages. Each field accepts 30,000 characters. PDF extraction runs in your browser. Refreshing clears unsaved work.</p>
            <div className="cf-row">
              <button className="cf-go" disabled={reading || !ready}
                onClick={() => setResult(compareSkills(job, resume))}>Compare skills →</button>
              {!job && !resume && <button disabled={reading} onClick={() => update(example.job, example.resume)}>Try an example</button>}
            </div>
          </section>
          <section className="cf-panel cf-summary" aria-live="polite">
            <h2>{result?.preset ? result.preset + ' preset' : 'Keyword coverage'}</h2>
            {result?.preset && <p className="cf-preset">Example skills for this title. Paste a full job description for employer-specific coverage.</p>}
            {result && result.percent !== null ? <>
              <div className="cf-meter">
                <svg viewBox="0 0 110 110" aria-hidden="true">
                  <circle cx="55" cy="55" r="46" />
                  <circle cx="55" cy="55" r="46" pathLength="100" strokeDasharray={result.percent + ' 100'} />
                </svg>
                <strong>{result.percent}%</strong>
              </div>
              <p>{result.matched.length} of {result.matched.length + result.missing.length} {result.preset ? 'example skills' : 'recognized job skills'} appear in your resume.</p>
              <h3>Found in both</h3>
              <div className="cf-tags">{result.matched.length ? result.matched.map(s => <span key={s}>{s}</span>) : 'No matches yet'}</div>
              <h3>Missing from resume text</h3>
              <div className="cf-tags cf-gaps">{result.missing.length ? result.missing.map(s => <span key={s}>{s}</span>) : 'All recognized terms found'}</div>
              <p className="cf-note">A fixed dictionary can miss terms or misread context. This percentage only counts mentions.</p>
            </> : <>
              <div className="cf-empty" aria-hidden="true">◎</div>
              <p>{result ? 'No supported skills detected in the posting. Include the technical requirements.' : 'Your comparison will appear here. Start with both text fields or try the example.'}</p>
            </>}
          </section>
          {result && <LocalReview job={job} resume={resume} />}
          {report && <>
            <section className="cf-panel">
              <div className="cf-row"><h2>Action plan</h2><span>{done.length}/3</span></div>
              {tasks.map((task, i) => <label className="cf-task" key={i}>
                <input type="checkbox" checked={done.includes(i)}
                  onChange={() => setDone(old => old.includes(i) ? old.filter(id => id !== i) : [...old, i])} />
                {task}
              </label>)}
              <a href={'data:text/plain;charset=utf-8,' + encodeURIComponent(report)} download="careerforge-plan.txt">Download plan ↓</a>
              <SaveReport kind="plan" text={report} />
            </section>
            <section className="cf-panel">
              <small>INTERVIEW PRACTICE · {question + 1}/3</small>
              <p aria-live="polite">{questions[question]}</p>
              <button onClick={() => setQuestion((question + 1) % questions.length)}>Next question →</button>
            </section>
          </>}
        </div>
      </div>
    </div>
  )
}
