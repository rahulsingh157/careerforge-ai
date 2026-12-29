import { readFileSync, writeFileSync } from 'node:fs'
const path = new URL('../src/routes/AppRoutes.tsx', import.meta.url)
const original = readFileSync(path, 'utf8')
const nl = original.includes('\r\n') ? '\r\n' : '\n'
if (original.includes("CareerForgeAccountPage")) {
  console.info('Account routes are already installed.')
  process.exit(0)
}
if (original.includes('verify-email')) throw Error('Existing verification route. No changes made.')
let source = original
for (const route of ['register', 'login', 'dashboard']) {
  const pattern = new RegExp('<Route\\s+path\\s*=\\s*([\'"])(/?)'+route+'\\1\\s+element\\s*=\\s*\\{\\s*\\(?\\s*<ComingSoonPage\\b(?:(?!<Route)[\\s\\S])*?\\/\\s*>\\s*\\)?\\s*\\}\\s*\\/\\s*>', 'g')
  const matches = [...source.matchAll(pattern)]
  if (matches.length !== 1) throw Error('Unexpected '+route+' placeholder. AppRoutes.tsx was left unchanged.')
  const match = matches[0]
  const prefix = match[2]
  const indent = source.slice(0, match.index).split('\n').pop().match(/^\s*/)[0]
  const page = name => '<Route path="'+prefix+name+'" element={<CareerForgeAccountPage key="'+name+'" page="'+name+'" />} />'
  const replacement = page(route) + (route === 'register' ? nl+indent+page('verify-email') : '')
  source = source.replace(match[0], replacement)
}
if (!source.includes('<ComingSoonPage')) {
  source = source.replace(/^import [^\r\n]*ComingSoonPage[^\r\n]*from ['"][^'"]*ComingSoonPage[^'"]*['"];?\r?\n/m, '')
}
source = "import CareerForgeAccountPage from '../pages/CareerForgeAccountPage'"+nl+source
writeFileSync(path, source)
console.info('Updated registration, verification, sign-in and dashboard routes.')
