import { strToU8, zipSync, type Zippable } from 'fflate'

const main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const office = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const rels = 'http://schemas.openxmlformats.org/package/2006/relationships'
const mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml'
const declaration = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'

interface Format {
  font: number
  fill?: number
  align?: 'right' | 'center'
  wrap?: boolean
  text?: boolean
}
const formats = {
  body: { font: 0, wrap: true, text: true },
  label: { font: 1, wrap: true, text: true },
  count: { font: 2, align: 'right' },
  amount: { font: 3, align: 'right', text: true },
  ref: { font: 3, text: true },
  alert: { font: 4, fill: 6, wrap: true, text: true },
  review: { font: 5, fill: 7, wrap: true, text: true },
  good: { font: 6, fill: 8, wrap: true, text: true },
  title: { font: 7, fill: 3 },
  tag: { font: 8, fill: 3 },
  note: { font: 1, fill: 4, wrap: true },
  header: { font: 8, fill: 5, wrap: true },
} satisfies Record<string, Format>

type Style = keyof typeof formats
type Value = string | number
export type Cell = Value | { value: Value; style: Style }
export type Column = [label: string, width: number, style?: Style]
export interface Sheet {
  name: string
  note: string
  columns: Column[]
  rows: Iterable<readonly Cell[]>
  tab: string
  onePage?: boolean
  freeze?: number
}

const styleNames = Object.keys(formats) as Style[]
const styleId = (name: Style, tinted = false) => 1 + styleNames.indexOf(name) * 2 + Number(tinted)

function styleSheet() {
  function font(color: string, size: number, bold = false, family = 'Calibri') {
    return `<font>${bold ? '<b/>' : ''}<sz val="${size}"/><color rgb="FF${color}"/><name val="${family}"/></font>`
  }
  const fonts = [
    font('273B41', 11),
    font('184E50', 11, true),
    font('174F51', 11, true, 'Consolas'),
    font('243B42', 10, false, 'Consolas'),
    font('963720', 11, true),
    font('805019', 11, true),
    font('116053', 11, true),
    font('FFFFFF', 15, true),
    font('FFFFFF', 11, true),
  ]
  const fills = [
    'none',
    'gray125',
    'F2F7F7',
    '133E43',
    'E0F0EB',
    '24635F',
    'FFE5DD',
    'FFF0CF',
    'DDF1E9',
  ]
  const xf = '<xf numFmtId="0" fontId="0" fillId="0" borderId="0"'
  const styles = [`${xf} xfId="0"/>`]
  for (const key of styleNames) {
    const format: Format = formats[key]
    for (const stripe of [0, 2]) {
      const alignment = format.wrap ? 'wrapText="1"' : 'shrinkToFit="1"'
      styles.push(
        `<xf numFmtId="${format.text ? 49 : 0}" fontId="${format.font}" fillId="${format.fill ?? stripe}" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyAlignment="1">` +
          `<alignment horizontal="${format.align ?? 'left'}" vertical="center" indent="1" ${alignment}/></xf>`,
      )
    }
  }
  return (
    `<styleSheet xmlns="${main}"><fonts count="${fonts.length}">${fonts.join('')}</fonts>` +
    `<fills count="${fills.length}">` +
    fills
      .map((fill, index) =>
        index < 2
          ? `<fill><patternFill patternType="${fill}"/></fill>`
          : `<fill><patternFill patternType="solid"><fgColor rgb="FF${fill}"/><bgColor indexed="64"/></patternFill></fill>`,
      )
      .join('') +
    '</fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
    `<cellStyleXfs count="1">${xf}/></cellStyleXfs><cellXfs count="${styles.length}">${styles.join('')}</cellXfs>` +
    '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>'
  )
}

// Escape literal OOXML control sequences before XML encoding. Replace characters
// XML 1.0 cannot represent, including unpaired UTF-16 surrogates.
function escape(value: string) {
  if (!/[&<>"_\u0000-\u001f\ud800-\udfff\ufffe\uffff]/u.test(value)) return value
  return value
    .replace(/[^\u0009\u000a\u000d\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu, '\ufffd')
    .replace(/_(?=x[\da-f]{4}_)/gi, '_x005F_')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll('\r', '&#13;')
}

function cell(address: string, style: number, value: Value) {
  const base = `<c r="${address}" s="${style}"`
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value)) throw new Error('Workbook counts must be safe integers.')
    return `${base}><v>${value}</v></c>`
  }
  if (!value) return `${base}/>`
  if (value.length > 32767) throw new Error('A value exceeds the Excel limit of 32,767 characters.')
  // All CSV values and notes are explicit strings, even text starting with =, +, - or @.
  const space = /^\s|\s$|[\t\n\r]/.test(value) ? ' xml:space="preserve"' : ''
  return `${base} t="inlineStr"><is><t${space}>${escape(value)}</t></is></c>`
}

function columnName(index: number): string {
  return (
    (index >= 26 ? columnName(Math.floor(index / 26) - 1) : '') + String.fromCharCode(65 + (index % 26))
  )
}

function worksheet(sheet: Sheet, scope: string) {
  const { columns, freeze = 1 } = sheet
  const names = columns.map((_, i) => columnName(i))
  const last = names.at(-1)!
  const split = columns.findIndex((_, i) => columns.slice(0, i).reduce((n, [, w]) => n + w, 0) >= 40)
  const titleEnd = names[split - 1]
  const tagStart = names[split]
  const topLeft = names[freeze] + '4'
  const colDefs = columns
    .map(([, width], i) => `<col min="${i + 1}" max="${i + 1}" width="${width}" customWidth="1"/>`)
    .join('')
  const headers = columns.map(([name], i) => cell(names[i] + '3', styleId('header'), name)).join('')

  // Bound intermediate JS string size when many CSVs supply tens of thousands of rows.
  const chunks: Uint8Array[] = []
  let body = ''
  function flush() {
    chunks.push(strToU8(body))
    body = ''
  }
  let row = 3
  for (const values of sheet.rows) {
    if (++row > 1048576) throw new Error(`Too many rows for the Excel sheet ${sheet.name}.`)
    if (values.length !== columns.length) throw new Error(`Unexpected column count on ${sheet.name}.`)
    let height = 23
    let cells = ''
    for (let i = 0; i < values.length; i++) {
      const item = values[i]
      const value = typeof item === 'object' ? item.value : item
      const [, width, kind] = columns[i]
      const style = typeof item === 'object' ? item.style : (kind ?? 'body')
      const format: Format = formats[style]
      if (format.wrap && typeof value === 'string' && value) {
        const lines = value
          .split(/\r\n?|\n/)
          .reduce(
            (total, part) => total + Math.max(1, Math.ceil(part.length / ((width - 3) * 0.88))),
            0,
          )
        height = Math.min(409, Math.max(height, 8 + 16 * lines))
      }
      cells += cell(names[i] + row, styleId(style, row % 2 !== 0), value)
    }
    body += `<row r="${row}" ht="${height}" customHeight="1">${cells}</row>`
    if (body.length >= 262144) flush()
  }
  flush()
  const start = `${declaration}<worksheet xmlns="${main}">
    <sheetPr><tabColor rgb="FF${sheet.tab}"/><pageSetUpPr fitToPage="1"/></sheetPr>
    <dimension ref="A1:${last}${row}"/>
    <sheetViews><sheetView showGridLines="0" zoomScale="90" workbookViewId="0">
      <pane xSplit="${freeze}" ySplit="3" topLeftCell="${topLeft}" activePane="bottomRight" state="frozen"/>
      <selection pane="topRight" activeCell="${names[freeze]}3" sqref="${names[freeze]}3"/>
      <selection pane="bottomLeft" activeCell="A4" sqref="A4"/>
      <selection pane="bottomRight" activeCell="${topLeft}" sqref="${topLeft}"/>
    </sheetView></sheetViews>
    <sheetFormatPr defaultRowHeight="23"/><cols>${colDefs}</cols><sheetData>
      <row r="1" ht="35" customHeight="1">${cell('A1', styleId('title'), 'Subnet Books   /   ' + sheet.name)}${cell(tagStart + '1', styleId('tag'), scope)}</row>
      <row r="2" ht="34" customHeight="1">${cell('A2', styleId('note'), sheet.note)}</row>
      <row r="3" ht="32" customHeight="1">${headers}</row>`
  const end = `</sheetData><autoFilter ref="A3:${last}${row}"/>
    <mergeCells count="3"><mergeCell ref="A1:${titleEnd}1"/><mergeCell ref="${tagStart}1:${last}1"/><mergeCell ref="A2:${last}2"/></mergeCells>
    <pageMargins left="0.3" right="0.3" top="0.45" bottom="0.45" header="0.2" footer="0.2"/>
    <pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="${sheet.onePage ? 1 : 0}"/>
    <headerFooter><oddFooter>&amp;LSubnet Books   /   &amp;A&amp;R&amp;P of &amp;N</oddFooter></headerFooter>
  </worksheet>`
  chunks.unshift(strToU8(start))
  chunks.push(strToU8(end))
  const bytes = new Uint8Array(chunks.reduce((sum, chunk) => sum + chunk.length, 0))
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.length
  }
  return bytes
}

export function xlsx(sheets: Sheet[], scope: string) {
  const parts: Zippable = {}
  const xml = (path: string, text: string) => {
    parts[path] = strToU8(declaration + text)
  }
  const relationship = (id: number, type: string, target: string) =>
    `<Relationship Id="rId${id}" Type="${office}/${type}" Target="${target}"/>`
  const content = (path: string, type: string) =>
    `<Override PartName="/xl/${path}" ContentType="${mime}.${type}+xml"/>`

  let links = relationship(1, 'styles', 'styles.xml')
  let types = content('workbook.xml', 'sheet.main') + content('styles.xml', 'styles')
  let list = ''
  let titles = ''
  for (const [i, sheet] of sheets.entries()) {
    const path = `worksheets/sheet${i + 1}.xml`
    parts['xl/' + path] = worksheet(sheet, scope)
    links += relationship(i + 2, 'worksheet', path)
    types += content(path, 'worksheet')
    list += `<sheet name="${escape(sheet.name)}" sheetId="${i + 1}" r:id="rId${i + 2}"/>`
    titles += `<definedName name="_xlnm.Print_Titles" localSheetId="${i}">'${escape(sheet.name)}'!$1:$3</definedName>`
  }
  xml(
    '[Content_Types].xml',
    `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
    <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
    <Default Extension="xml" ContentType="application/xml"/>${types}</Types>`,
  )
  xml(
    '_rels/.rels',
    `<Relationships xmlns="${rels}">${relationship(1, 'officeDocument', 'xl/workbook.xml')}</Relationships>`,
  )
  xml(
    'xl/workbook.xml',
    `<workbook xmlns="${main}" xmlns:r="${office}"><bookViews><workbookView activeTab="0"/></bookViews><sheets>${list}</sheets><definedNames>${titles}</definedNames></workbook>`,
  )
  xml('xl/_rels/workbook.xml.rels', `<Relationships xmlns="${rels}">${links}</Relationships>`)
  xml('xl/styles.xml', styleSheet())
  // Deterministic ZIP metadata also keeps the local export time out of the file.
  return zipSync(parts, { level: 6, mtime: new Date(1980, 0, 1) })
}
