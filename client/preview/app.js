import { compareSkills } from './roleSkills.js'

const el = id => document.getElementById(id)
const job = el('job')
const resume = el('resume')
const notice = el('notice')
const hint = notice.textContent
let plan = ''
function reset() {
  plan = ''
  notice.textContent = hint
  el('compare').disabled = !job.value.trim() || !resume.value.trim()
  el('output').hidden = true
  el('empty').hidden = false
  el('prompt').textContent = 'Enter both texts or try the example to see matched and missing skills.'
}
for (const field of [job, resume]) field.addEventListener('input', reset)
function tags(id, values, fallback) {
  const box = el(id)
  box.replaceChildren()
  if (!values.length) box.textContent = fallback
  for (const value of values) {
    const tag = document.createElement('span')
    tag.textContent = value
    box.append(tag)
  }
}
function compare() {
  reset()
  if (el('compare').disabled) return
  const { matched, missing, percent, preset } = compareSkills(job.value, resume.value)
  if (percent === null) {
    el('prompt').textContent = 'No recognized skills. Paste the technical requirements from the posting.'
  } else {
    el('output').hidden = false
    el('empty').hidden = true
    el('score').textContent = percent + '%'
    el('arc').setAttribute('stroke-dasharray', percent + ' 100')
    el('count').textContent = matched.length + ' of ' + (matched.length + missing.length) +
      (preset ? ' example skills for ' + preset : ' recognized job skills') + ' appear in your resume.'
    tags('matched', matched, 'No matches yet')
    tags('missing', missing, 'All recognized terms found')
    el('edit').textContent = missing.length
      ? 'If you have used ' + missing[0] + ', describe one task and its outcome. Otherwise, build a small example before adding it.'
      : 'Choose one project and describe what changed for users after your work.'
    el('question').textContent = matched.length
      ? 'Why did you choose ' + matched[0] + ' for your project, and what trade-off did you make?'
      : 'Which project best shows your ability to learn a new tool?'
    plan = ['CareerForge AI', el('score').textContent, el('count').textContent,
      'Matched: ' + (matched.join(', ') || 'None'), 'Missing: ' + (missing.join(', ') || 'None'),
      'Next edit', el('edit').textContent, 'Interview practice', el('question').textContent].join('\n\n')
  }
  if (window.innerWidth <= 760) el('prompt').closest('section').scrollIntoView()
}
el('example').onclick = () => {
  if ((job.value || resume.value) && !window.confirm('Replace both fields with the example?')) return
  job.value = 'Frontend intern building React interfaces with TypeScript, CSS and REST APIs. We use Git and Vitest.'
  resume.value = 'Built a React product search with JavaScript, responsive CSS and REST APIs. Tracked changes with Git.'
  compare()
}
el('compare').onclick = compare
el('clear').onclick = () => {
  job.value = resume.value = ''
  reset()
  job.focus()
}
el('import').onclick = () => el('file').click()
el('file').onchange = async event => {
  const file = event.target.files[0]
  event.target.value = ''
  if (!file || (resume.value && !window.confirm('Replace resume text after successful import?'))) return
  const controls = [resume, job, el('example'), el('clear'), el('import'), el('compare')]
  controls.forEach(control => { control.disabled = true })
  notice.textContent = 'Reading PDF in your browser…'
  try {
    const { extractResume } = await import('./resumePdf.js')
    resume.value = await extractResume(file)
    reset()
    notice.textContent = 'PDF imported. Check the text before comparing.'
  } catch {
    notice.textContent = 'Could not read this PDF. Use a text-based PDF up to 5 MB and 10 pages or paste your text.'
  } finally {
    controls.forEach(control => { control.disabled = false })
    el('compare').disabled = !job.value.trim() || !resume.value.trim()
  }
}
el('download').onclick = () => {
  if (!plan) return
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([plan], { type: 'text/plain;charset=utf-8' }))
  link.download = 'careerforge-plan.txt'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 30000)
}
reset()
