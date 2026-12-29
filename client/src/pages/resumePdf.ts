import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist'

GlobalWorkerOptions.workerSrc = workerUrl

export class ImportProblem extends Error {}

export async function extractResume(file: File): Promise<string> {
  if (!file.size || file.size > 5 * 1024 * 1024) {
    throw new ImportProblem('Choose a nonempty PDF up to 5 MB.')
  }
  const data = new Uint8Array(await file.arrayBuffer())
  if (new TextDecoder().decode(data.subarray(0, 5)) !== '%PDF-') {
    throw new ImportProblem('Choose a valid PDF file.')
  }
  const task = getDocument({ data, useWorkerFetch: false, useSystemFonts: false })
  let expired = false
  const timer = setTimeout(() => {
    expired = true
    void task.destroy().catch(() => undefined)
  }, 20000)
  try {
    const pdf = await task.promise
    if (pdf.numPages > 10) throw new ImportProblem('Choose a resume with 10 pages or fewer.')
    let text = ''
    for (let n = 1; n <= pdf.numPages; n++) {
      const page = await pdf.getPage(n)
      const content = await page.getTextContent()
      let line = ''
      const lines: string[] = []
      for (const item of content.items) {
        if (!('str' in item)) continue
        line += item.str
        if (item.hasEOL) {
          if (line.trim()) lines.push(line.trim())
          line = ''
        }
      }
      if (line.trim()) lines.push(line.trim())
      page.cleanup()
      if (!lines.length) {
        throw new ImportProblem('A page has no selectable text. Paste the resume manually or use a text-based PDF.')
      }
      text += (text ? '\n\n' : '') + lines.join('\n')
      if (text.length > 30000) {
        throw new ImportProblem('The extracted text exceeds 30,000 characters. Paste the relevant sections instead.')
      }
    }
    if (!text.trim()) throw new ImportProblem('No readable text found. Paste your resume instead.')
    return text
  } catch (error) {
    if (expired) throw new ImportProblem('Reading timed out. Try a smaller file or paste the text.')
    if (error instanceof Error && error.name === 'PasswordException') {
      throw new ImportProblem('This PDF requires a password. Paste the resume text instead.')
    }
    throw error
  } finally {
    clearTimeout(timer)
    if (!expired) await task.destroy().catch(() => undefined)
  }
}
