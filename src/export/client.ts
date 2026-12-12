import { zipSync, strToU8 } from 'fflate'
import { sample } from '../data/sample'
import { runId } from '../engine/run'
import type { Decisions, Report } from '../engine/model'

export const mimeXlsx = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
export function save(name: string, content: Uint8Array | string, type: string) {
  const blob = new Blob([typeof content === 'string' ? content : new Uint8Array(content)], { type })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.style.display = 'none'
  document.body.append(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000)
}

export function downloadExamples() {
  const zip = zipSync(Object.fromEntries(sample.map((x) => [x.name, strToU8(x.text)])), { level: 6 })
  save('subnet-books-examples.zip', zip, 'application/zip')
}

async function checkpoint(report: Report, decisions: Decisions) {
  return { format: 'subnet-books/notes-v1', fingerprint: await runId(report), decisions }
}
export async function saveNotes(report: Report, decisions: Decisions) {
  const body = await checkpoint(report, decisions)
  save('subnet-books-notes.json', JSON.stringify(body, null, 2) + '\n', 'application/json')
}
export async function parseNotes(text: string, report: Report): Promise<Decisions> {
  if (text.length > 4_194_304 || new TextEncoder().encode(text).byteLength > 4_194_304)
    throw new Error('Choose a Subnet Books notes file under 4 MiB.')
  const invalid = 'This is not a supported Subnet Books notes file.'
  let input
  try {
    input = JSON.parse(text)
  } catch {
    throw new Error(invalid)
  }
  if (
    !input ||
    input.format !== 'subnet-books/notes-v1' ||
    !input.decisions ||
    typeof input.decisions !== 'object' ||
    Array.isArray(input.decisions)
  )
    throw new Error(invalid)
  if (input.fingerprint !== (await runId(report)))
    throw new Error(
      'These notes belong to another review. Select the same files in the same order with the same matching options.',
    )
  const available = new Set(report.findings.map((f) => f.id))
  const decisions: Decisions = {}
  for (const [id, d] of Object.entries(input.decisions)) {
    if (
      !available.has(id) ||
      !d ||
      typeof d !== 'object' ||
      !('note' in d) ||
      typeof d.note !== 'string' ||
      d.note.length > 1000 ||
      !('status' in d) ||
      (d.status !== 'open' && d.status !== 'explained' && d.status !== 'follow-up')
    )
      throw new Error(invalid)
    decisions[id] = { status: d.status, note: d.note }
  }
  return decisions
}
