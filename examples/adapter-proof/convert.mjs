// Copyright (c) 2026 Cairn Works. SPDX-License-Identifier: MIT
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const help = `Preview a fictional one-wallet TAO export without writing files
  node convert.mjs example.csv

Create a new folder containing converted.csv and errors.csv
  node convert.mjs example.csv --out review

Use an existing UTF-8 file with the heading UTC,In,Out.
Exit codes are 0 for all accepted, 2 for rejected rows and 1 for a fatal error.`

const places = 9
const heading = 'Date,Type,Received Quantity,Received Currency,Sent Quantity,Sent Currency'

function readInput(path) {
  const info = statSync(path)
  if (!info.isFile()) throw new Error('Choose a regular CSV file.')
  if (info.size > 1024 * 1024) throw new Error('This sample accepts files up to 1 MiB.')
  const bytes = readFileSync(path)
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    throw new Error('Invalid UTF-8. Save the CSV as UTF-8 and try again.')
  }
}

// Match a whole quoted or unquoted field at the current position, including its delimiter.
function fields(line, number) {
  const cell = /(?:"((?:[^"]|"")*)"|([^",]*))(,|$)/y
  const result = []
  while (true) {
    const match = cell.exec(line)
    if (!match) throw new Error(`Invalid CSV quoting on line ${number}. Use one line per record.`)
    result.push((match[1] ?? match[2]).replaceAll('""', '"'))
    if (!match[3]) return result
  }
}

function validMinute(text) {
  if (!/^(?!0000)\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(text)) return false
  const iso = text.replace(' ', 'T') + ':00.000Z'
  const date = new Date(iso)
  return Number.isFinite(date.getTime()) && date.toISOString() === iso
}

// Sum integer billionths. The ledger keeps the positive amount's original digits.
function amount(text, side) {
  if (text === '') return 0n
  if (!/^\d+(?:\.\d+)?$/.test(text)) return `invalid_${side}`
  const [whole, fraction = ''] = text.split('.')
  if (fraction.length > places) return `precision_${side}`
  return BigInt(whole + fraction.padEnd(places, '0'))
}

function format(value) {
  const digits = (value < 0n ? -value : value).toString().padStart(places + 1, '0')
  const fraction = digits.slice(-places).replace(/0+$/, '')
  return (value < 0n ? '-' : '') + digits.slice(0, -places) + (fraction ? '.' + fraction : '')
}

function movement(line, number) {
  if (line === '') return 'blank_line'
  const row = fields(line, number)
  if (row.length !== 3) return 'column_count'
  const [date, incoming, outgoing] = row
  if (!validMinute(date)) return 'invalid_utc'
  const received = amount(incoming, 'in')
  if (typeof received === 'string') return received
  const sent = amount(outgoing, 'out')
  if (typeof sent === 'string') return sent
  if (received && sent) return 'both_positive'
  if (!received && !sent) return 'neither_positive'
  const csv = received ? `${date},RECEIVE,${incoming},TAO,,` : `${date},SEND,,,${outgoing},TAO`
  return { received, sent, csv }
}

function convert(source) {
  const lines = source.split(/\r\n|\r|\n/)
  if (lines.at(-1) === '') lines.pop()
  const header = fields(lines[0] ?? '', 1)
  if (header.length !== 3 || header.join(',') !== 'UTC,In,Out') {
    throw new Error('Expected exactly UTC,In,Out on line 1.')
  }
  if (lines.length < 2) throw new Error('Expected at least one row after the header.')
  const ledger = [heading]
  const errors = ['line,reason']
  let received = 0n
  let sent = 0n
  for (let i = 1; i < lines.length; i++) {
    const item = movement(lines[i], i + 1)
    if (typeof item === 'string') {
      errors.push(`${i + 1},${item}`)
    } else {
      ledger.push(item.csv)
      received += item.received
      sent += item.sent
    }
  }
  const summary = [
    `Read ${lines.length - 1} | Accepted ${ledger.length - 1} | Rejected ${errors.length - 1}`,
    `Received ${format(received)} TAO | Sent ${format(sent)} TAO | Net ${format(received - sent)} TAO`,
  ]
  return { ledger, errors, summary }
}

function save(folder, ledger, errors) {
  // Creating the directory exclusively prevents reuse of earlier results.
  mkdirSync(folder, { mode: 0o700 })
  try {
    for (const [name, rows] of [
      ['converted.csv', ledger],
      ['errors.csv', errors],
    ]) {
      writeFileSync(join(folder, name), rows.join('\n') + '\n', { flag: 'wx', mode: 0o600 })
    }
  } catch (error) {
    throw new Error(`Output incomplete (${error.code}). Discard the new folder and retry.`)
  }
}

function main(args) {
  if (args.length === 1 && ['--help', '-h'].includes(args[0])) return console.log(help)
  const [input, flag, folder] = args
  if (
    !input ||
    input.startsWith('-') ||
    !(args.length === 1 || (args.length === 3 && flag === '--out' && folder && !folder.startsWith('-')))
  ) {
    throw new Error(`Supply an input file and optionally --out NEW_FOLDER.\n\n${help}`)
  }
  const { ledger, errors, summary } = convert(readInput(input))
  if (folder) {
    save(folder, ledger, errors)
    console.log(`Wrote converted.csv and errors.csv in ${JSON.stringify(folder)}.\n`)
  } else {
    console.log('Preview only. No files written.\n')
    console.log(`--- converted.csv ---\n${ledger.join('\n')}\n`)
    console.log(`--- errors.csv ---\n${errors.join('\n')}\n`)
  }
  console.log(summary.join('\n'))
  if (errors.length > 1) {
    console.log('Review the rejected lines. Totals include accepted rows only. Exit code 2.')
    process.exitCode = 2
  }
}

try {
  main(process.argv.slice(2))
} catch (error) {
  const message =
    error.code === 'EEXIST'
      ? 'Output path already exists. Choose a new folder.'
      : error.code
        ? `File operation failed (${error.code}). Check the input, parent folder and permissions.`
        : error.message
  console.error(`Error — ${message}`)
  process.exitCode = 1
}
