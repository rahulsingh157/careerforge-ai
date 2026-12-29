const skills = [
  'React|react.js|reactjs', 'Next.js|nextjs', 'JavaScript|js|ecmascript', 'TypeScript|ts',
  'HTML|html5', 'CSS|css3', 'Tailwind CSS|tailwind|tailwindcss', 'Redux|redux toolkit',
  'Vue|vue.js|vuejs', 'Angular', 'Svelte', 'Vite', 'Webpack', 'GraphQL',
  'Node.js|nodejs|node js', 'Express|express.js|expressjs', 'REST|restful|rest apis|rest api',
  'MongoDB|mongo', 'Mongoose', 'PostgreSQL|postgres', 'MySQL', 'SQL', 'SQLite', 'Redis',
  'Python', 'Django', 'Flask', 'FastAPI', 'Java', 'Spring Boot', 'C++|cpp', 'C#|c sharp',
  'Golang', 'Rust', 'Kotlin', 'Flutter', 'React Native', 'PHP', '.NET|dotnet',
  'Git', 'GitHub', 'CI/CD|ci cd', 'Docker', 'Kubernetes|k8s', 'AWS|amazon web services',
  'Azure', 'GCP|google cloud', 'Linux', 'Jest', 'Vitest', 'Cypress', 'Playwright',
  'Figma', 'Accessibility|a11y|wcag', 'Data structures|dsa', 'Algorithms',
  'Machine learning|ml', 'Deep learning', 'PyTorch', 'TensorFlow', 'Pandas', 'NumPy',
  'LangChain', 'OpenAI', 'Power BI|powerbi', 'Excel', 'Tableau',
]

const dictionary = skills.map(entry => {
  const aliases = entry.split('|')
  const patterns = aliases.map(alias => {
    const escaped = alias.replace(/[.*+?^$\x7b\x7d()|[\]\\]/g, '\\$&')
    return new RegExp('(?:^|[^a-z0-9_.])' + escaped + '(?![a-z0-9_+#])', 'i')
  })
  return { label: aliases[0] ?? entry, patterns }
})

function extract(text: string) {
  const clean = text.replace(/\s+/g, ' ')
  return dictionary.filter(item => item.patterns.some(pattern => pattern.test(clean)))
    .map(item => item.label)
}

function presetFor(job: string) {
  const title = job.trim().toLowerCase().replace(/[-\s]+/g, ' ')
    .replace(/^(junior |entry level |senior )/, '')
    .replace(/ (developer|engineer|intern)( intern)?$/, '')
  switch (title) {
    case 'front end':
    case 'frontend':
      return { name: 'Frontend', skills: 'HTML CSS JavaScript TypeScript React REST Git Accessibility' }
    case 'back end':
    case 'backend':
      return { name: 'Backend (Node.js)', skills: 'Node.js Express REST SQL Git Docker' }
    case 'full stack':
    case 'fullstack':
    case 'mern stack':
      return { name: 'Full stack (MERN)', skills: 'HTML CSS JavaScript React Node.js Express MongoDB REST Git' }
    case 'data analyst':
      return { name: 'Data analyst', skills: 'SQL Python Pandas Excel Power BI' }
    default:
      return null
  }
}

export function compareSkills(job: string, resume: string) {
  const preset = presetFor(job)
  const target = extract(preset?.skills ?? job)
  const present = new Set(extract(resume))
  const matched = target.filter(skill => present.has(skill))
  const missing = target.filter(skill => !present.has(skill))
  const percent = target.length ? Math.round(100 * matched.length / target.length) : null
  return { matched, missing, percent, preset: preset?.name }
}
