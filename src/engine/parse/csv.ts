export interface RecordLine {
  line: number
  cells: string[]
}

export function fileError(file: number, line: number, detail: string): Error {
  // Do not echo a filename, a header supplied by the user, or cell contents.
  return new Error(`File ${file}, line ${line}. ${detail}`)
}

const maxColumns = 128
const maxField = 16_384

function delimiter(text: string): string {
  // Only inspect the first nonempty record. Delimiters inside quoted names
  // and comments must not influence how the rest of the file is read.
  let quoted = false
  let started = false
  for (const char of text) {
    if (char === '"') quoted = !quoted
    if (!quoted) {
      if (char === ',' || char === ';' || char === '\t') return char
      if ((char === '\r' || char === '\n') && started) break
    }
    if (!/\s/.test(char)) started = true
  }
  return ','
}

/** RFC 4180 quoting with physical line numbers, including embedded CR/LF. */
export function* readCsv(text: string, file: number): Generator<RecordLine> {
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1)
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffd]/.test(text)) {
    throw new Error(`File ${file}. Use the original UTF-8 CSV, without binary or damaged text.`)
  }
  const separator = delimiter(text)
  let line = 1
  let start = 1
  let cells: string[] = []
  let field = ''
  let quoted = false
  let closed = false
  for (let i = 0; i <= text.length; i++) {
    const char = text[i]
    const end = i === text.length
    const newline = char === '\n' || char === '\r'
    const crlf = char === '\r' && text[i + 1] === '\n'
    if (quoted) {
      if (end) throw fileError(file, start, 'Unclosed CSV quote. Download the complete file again.')
      if (char === '"') {
        if (text[i + 1] === '"') {
          field += '"'
          i++
        } else {
          quoted = false
          closed = true
        }
      } else {
        field += char
        if (newline) {
          if (crlf) field += text[++i]
          line++
        }
      }
    } else if (char === separator || newline || end) {
      if (cells.length >= maxColumns) throw fileError(file, start, 'The CSV exceeds 128 columns.')
      cells.push(field.trim())
      field = ''
      if (newline || end) {
        if (cells.length > 1 || cells[0] || closed) yield { line: start, cells }
        cells = []
        if (crlf) i++
        start = ++line
      }
      closed = false
    } else if (closed) {
      if (char !== ' ' && char !== '\t')
        throw fileError(file, start, 'Unexpected text after a CSV quote.')
    } else if (char === '"') {
      if (field.trim()) throw fileError(file, start, 'Unexpected quote in an unquoted CSV field.')
      field = ''
      quoted = true
    } else {
      field += char
    }
    if (field.length > maxField) throw fileError(file, start, 'A CSV field exceeds 16,384 characters.')
  }
}
