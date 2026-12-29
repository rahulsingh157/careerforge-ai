import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { createRequire, stripTypeScriptTypes } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const out = join(here, 'dist')
const pdf = dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json'))
await mkdir(out, { recursive: true })
for (const name of ['index.html', 'app.js', 'style.css']) {
  await copyFile(join(here, name), join(out, name))
}
for (const name of ['pdf.mjs', 'pdf.worker.min.mjs']) {
  await copyFile(join(pdf, 'build', name), join(out, name))
}
await copyFile(join(pdf, 'LICENSE'), join(out, 'PDFJS-LICENSE.txt'))
for (const name of ['roleSkills', 'resumePdf']) {
  const input = await readFile(join(here, '../src/pages', name + '.ts'), 'utf8')
  const source = input.replace("import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'",
    "const workerUrl = new URL('./pdf.worker.min.mjs', import.meta.url).href")
    .replace("from 'pdfjs-dist'", "from './pdf.mjs'")
  if (source.includes('pdfjs-dist')) throw Error('Check the PDF module imports.')
  await writeFile(join(out, name + '.js'), stripTypeScriptTypes(source))
}
console.info('Portfolio preview built in client/preview/dist')
