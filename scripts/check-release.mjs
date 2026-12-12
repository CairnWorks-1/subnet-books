// Run after npm run build. Exercise the same files a release recipient downloads.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { unzipSync } from 'fflate'

const root = fileURLToPath(new URL('../', import.meta.url))
const cli = 'subnet-books.mjs'
const workbook = 'subnet-books-example.xlsx'
const edition = 'subnet-books.zip'
const adapter = 'adapter-proof.zip'
const staticSite = 'subnet-books-static.zip'
const downloads = [edition, cli, workbook, adapter, staticSite]
const staticFiles = ['index.html', 'registration-check.html', 'cover.png', edition]
const monthlyFiles = [
  'README.md',
  'taostats.csv',
  'history-before.csv',
  'history-corrected.csv',
  'verify.mjs',
]
const demoFiles = [
  ...['TAO', 'SN8', 'SN19', 'SN41', 'SN64'].map((asset) => `examples/demo-taostats-${asset}.csv`),
  'examples/demo-cointracker-transactions.csv',
]
const editionFiles = [
  'Subnet Books.html',
  'Subnet Books example.xlsx',
  cli,
  'registration-check.html',
  'READ ME.txt',
  'CLI.md',
  'Example walkthrough.md',
  'LICENSE.txt',
  'Third-party notices.txt',
  ...demoFiles,
  ...monthlyFiles.map((name) => 'monthly-review/' + name),
]
const adapterFiles = [
  'README.md',
  'LICENSE',
  'example.csv',
  'convert.mjs',
  'convert.test.mjs',
  'expected/converted.csv',
  'expected/errors.csv',
]

const sha = (bytes, encoding = 'hex') => createHash('sha256').update(bytes).digest(encoding)
const utf8 = (bytes) => new TextDecoder('utf-8', { fatal: true }).decode(bytes)
const sameBytes = (a, b, label) => assert.ok(Buffer.from(a).equals(b), `Different bytes: ${label}`)

function exactNames(label, names, expected) {
  const missing = new Set(expected)
  for (const name of names) {
    assert.ok(missing.delete(name), `${label}: unexpected or duplicate entry ${JSON.stringify(name)}`)
  }
  assert.equal(missing.size, 0, `${label}: missing ${[...missing].join(', ')}`)
}

function fields(label, actual, expected) {
  for (const [key, value] of Object.entries(expected)) {
    assert.equal(actual?.[key], value, `${label}.${key}: expected ${value}, got ${actual?.[key]}`)
  }
}

function directory(folder, expected) {
  const files = {}
  for (const entry of readdirSync(folder, { withFileTypes: true, recursive: true })) {
    const path = join(entry.parentPath, entry.name)
    const name = relative(folder, path).split(sep).join('/')
    if (entry.isDirectory() && expected.some((file) => file.startsWith(name + '/'))) continue
    assert.ok(entry.isFile() && expected.includes(name), `${folder}: unexpected path ${name}`)
    files[name] = readFileSync(path)
    assert.ok(files[name].length, `${name}: empty file in ${folder}`)
  }
  exactNames(folder, Object.keys(files), expected)
  return files
}

function archive(label, bytes, expected) {
  // fflate's filter sees each central-directory entry, including duplicate names.
  const names = []
  const files = unzipSync(bytes, {
    filter({ name, attrs, originalSize }) {
      assert.ok(expected.includes(name), `${label}: unexpected path ${JSON.stringify(name)}`)
      const type = (attrs >>> 16) & 0o170000
      assert.ok((!type || type === 0o100000) && !(attrs & 16), `${label}: non-file entry ${name}`)
      assert.ok(originalSize > 0, `${label}: empty entry ${name}`)
      names.push(name)
      return true
    },
  })
  exactNames(label, names, expected)
  return files
}

function checksums(release) {
  const lines = utf8(release.SHA256SUMS)
    .replace(/\r?\n$/, '')
    .split(/\r?\n/)
  const entries = lines.map((line) => {
    const match = /^([\da-f]{64}) [ *](.+)$/.exec(line)
    assert.ok(match, `Invalid SHA256SUMS line: ${JSON.stringify(line)}`)
    return match.slice(1)
  })
  exactNames(
    'SHA256SUMS',
    entries.map(([, name]) => name),
    downloads,
  )
  for (const [digest, name] of entries) {
    assert.equal(sha(release[name]), digest, `SHA256SUMS: digest mismatch for ${name}`)
  }
}

function page(label, html, { guide = false, connect = "'none'" } = {}) {
  // Hash the inline script text as HTML interprets its line endings.
  const hashes = []
  const markup = html.replace(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi, (_, attrs, js) => {
    assert.ok(!/\ssrc\s*=/i.test(attrs) && js.trim(), `${label}: expected an inline script`)
    hashes.push(`'sha256-${sha(js.replace(/\r\n?/g, '\n'), 'base64')}'`)
    return '<script></script>'
  })
  assert.equal(hashes.length > 0, !guide, `${label}: unexpected script count ${hashes.length}`)
  const head = markup.match(/<head\b[^>]*>([\s\S]*?)<\/head>/i)?.[1] ?? ''
  const metas = [...head.matchAll(/<meta\b[^>]*>/gi)].filter(([tag]) =>
    /\bhttp-equiv\s*=\s*["']content-security-policy["']/i.test(tag),
  )
  assert.equal(metas.length, 1, `${label}: expected one CSP meta element in the head`)
  const [meta] = metas[0]
  assert.ok(!/<script\b/i.test(head.slice(0, metas[0].index)), `${label}: CSP follows a script`)
  const policy = meta.match(/\bcontent\s*=\s*(["'])([\s\S]*?)\1/i)?.[2] ?? ''
  const directives = new Map()
  for (const part of policy.split(';').filter((value) => value.trim())) {
    const [name, ...values] = part.trim().split(/\s+/)
    assert.ok(!directives.has(name), `${label}: duplicate ${name} directive`)
    directives.set(name, values)
  }
  const fallback = directives.get('default-src') ?? []
  exactNames(label + ' default-src', fallback, ["'none'"])
  exactNames(label + ' connect-src', directives.get('connect-src') ?? fallback, [connect])
  const scripts = directives.get('script-src') ?? fallback
  exactNames(label + ' script-src', scripts, guide ? ["'none'"] : [...new Set(hashes)])
  if (directives.has('script-src-elem')) {
    exactNames(label + ' script-src-elem', directives.get('script-src-elem'), scripts)
  }
  const styles = [...markup.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style\s*>/gi)]
  assert.ok(
    styles.some(([, css]) => css.trim()),
    `${label}: missing inline styles`,
  )
  assert.doesNotMatch(
    markup,
    /<link\b[^>]*\brel\s*=\s*["'](?:stylesheet|modulepreload)["']/i,
    `${label}: external asset`,
  )
  for (const [, css] of styles) {
    assert.doesNotMatch(css, /@import\b/i, `${label}: CSS import`)
    for (const [, url] of css.matchAll(/\burl\(\s*['"]?([^)'"]+)/gi)) {
      assert.ok(/^(?:data:|#)/i.test(url), `${label}: non-embedded CSS resource ${url.slice(0, 80)}`)
    }
  }
}

function extract(files, folder) {
  for (const [name, bytes] of Object.entries(files)) {
    const path = join(folder, name)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, bytes, { flag: 'wx' })
  }
}

function run(cwd, args, status) {
  const child = spawnSync(process.execPath, args, { cwd, encoding: 'utf8', timeout: 30_000 })
  if (child.error) throw child.error
  assert.equal(
    child.status,
    status,
    `node ${args.join(' ')}: expected exit ${status}, got ${child.status ?? child.signal}\n${child.stderr}${child.stdout}`,
  )
  return child.stdout
}

function checkAdapter(files, folder) {
  extract(files, folder)
  const output = run(folder, ['convert.mjs', 'example.csv', '--out', 'review'], 2)
  assert.match(output, /Read 3 \| Accepted 2 \| Rejected 1/)
  assert.match(output, /Received 0\.3 TAO \| Sent 0\.301 TAO \| Net -0\.001 TAO/)
  const results = directory(join(folder, 'review'), ['converted.csv', 'errors.csv'])
  for (const [name, bytes] of Object.entries(results)) {
    sameBytes(bytes, files['expected/' + name], 'adapter output ' + name)
  }
  assert.equal(utf8(results['errors.csv']), 'line,reason\n4,both_positive\n')
}

function checkCli(files, folder) {
  extract(files, folder)
  const summary = (...args) => JSON.parse(run(folder, [cli, '--json', '--check', ...args], 1))
  summary('--sample', '--workbook', 'fresh.xlsx')
  // Compare workbook contents independently of ZIP compression and timestamps.
  const fresh = unzipSync(readFileSync(join(folder, 'fresh.xlsx')))
  assert.ok(fresh['xl/workbook.xml'], 'CLI sample export is missing xl/workbook.xml')
  const shipped = archive(workbook, files['Subnet Books example.xlsx'], Object.keys(fresh))
  for (const name of Object.keys(fresh)) sameBytes(shipped[name], fresh[name], workbook + '/' + name)
  const demo = summary('--', ...demoFiles)
  fields('demo rows', demo.rows, { total: 58 })
  fields('demo links', demo.links, { coinTrackerLinks: 28, swapPairs: 4 })
  fields('demo findings', demo.findings, { check: 2, review: 2, info: 0 })

  const inputs = ['--', 'monthly-review/taostats.csv', 'monthly-review/history-before.csv']
  const wallet = ['--tracker-wallet', 'Kiln operations']
  const before = summary(...wallet, ...inputs)
  fields('original links', before.links, { coinTrackerLinks: 1 })
  fields('original findings', before.findings, { check: 1, review: 2, info: 0 })
  const after = summary(
    ...wallet,
    '--compare-history',
    'monthly-review/history-corrected.csv',
    ...inputs,
  )
  fields('monthly case', after, { comparison: 'compared' })
  fields('monthly scope', after.scope, {
    sourceRows: 4,
    selected: 2,
    omitted: 2,
    outside: 1,
    unassigned: 1,
    partial: 1,
  })
  fields('monthly rows', after.rows, {
    total: 4,
    eligibleTaostats: 2,
    eligibleCoinTracker: 1,
    excluded: 1,
  })
  fields('corrected links', after.links, { coinTrackerLinks: 2, swapPairs: 0 })
  fields('corrected findings', after.findings, { check: 0, review: 2, info: 0 })
  fields('monthly revision', after.revision, {
    added: 1,
    lost: 0,
    stable: 1,
    beforeFindings: 3,
    afterFindings: 2,
  })
}

function check(scratch) {
  const release = directory(join(root, 'out/release'), [...downloads, 'SHA256SUMS'])
  checksums(release)
  const dist = directory(join(root, 'dist'), [
    ...staticFiles,
    adapter,
    'studio.html',
    'support.html',
    'walkthrough.html',
    'walkthrough.mp4',
    'walkthrough.vtt',
    'walkthrough.png',
    'sitemap.xml',
    'robots.txt',
    '.herenow/data.json',
  ])
  const offline = archive(edition, release[edition], editionFiles)
  const converter = archive(adapter, release[adapter], adapterFiles)
  const site = archive(staticSite, release[staticSite], staticFiles)
  for (const name of [edition, adapter])
    sameBytes(release[name], dist[name], name + ' in dist and release')
  for (const name of staticFiles) sameBytes(dist[name], site[name], name + ' in dist and static ZIP')
  sameBytes(offline[cli], release[cli], cli + ' in offline ZIP and release')
  sameBytes(
    offline['Subnet Books example.xlsx'],
    release[workbook],
    'packaged and standalone sample workbook',
  )
  console.log('Verified five checksums, release and site inventories, and three ZIP allowlists.')

  const index = utf8(site['index.html'])
  const local = utf8(offline['Subnet Books.html'])
  const downloadLink = /<a\b[^>]*\bhref=["']\.\/subnet-books\.zip["'][^>]*>[^<]*<\/a>\s*(?:·\s*)?/i
  assert.match(index, downloadLink, 'Static index is missing the offline download')
  page('dist/index.html', index)
  page('offline/Subnet Books.html', local)
  assert.ok(
    local === index.replace(downloadLink, ''),
    'Online and offline HTML differ beyond the download link',
  )
  const studio = utf8(dist['studio.html'])
  page('studio.html', studio, { connect: "'self'" })
  assert.match(
    studio,
    /href=["']\.\/adapter-proof\.zip["']/i,
    'Studio page is missing its adapter download',
  )
  page('support.html', utf8(dist['support.html']))
  const tour = utf8(dist['walkthrough.html'])
  page('walkthrough.html', tour, { guide: true })
  assert.ok(['mp4', 'png', 'vtt'].every((ext) => tour.includes('./walkthrough.' + ext)))
  assert.ok(utf8(dist['walkthrough.vtt']).startsWith('WEBVTT'))
  assert.equal(Buffer.from(dist['walkthrough.mp4']).toString('ascii', 4, 8), 'ftyp')
  sameBytes(
    dist['walkthrough.png'].subarray(0, 8),
    dist['cover.png'].subarray(0, 8),
    'walkthrough poster PNG',
  )
  const guide = utf8(site['registration-check.html'])
  const localGuide = utf8(offline['registration-check.html'])
  assert.match(
    localGuide,
    /href="\.\/Subnet%20Books\.html\?demo=1"/i,
    'Offline guide is missing its demo link',
  )
  assert.ok(
    localGuide.replaceAll('./Subnet%20Books.html', './') === guide,
    'Packaged and published guides differ',
  )
  page('registration-check.html', guide, { guide: true })
  page('offline/registration-check.html', localGuide, { guide: true })
  sameBytes(
    dist['cover.png'].subarray(0, 8),
    Buffer.from('89504e470d0a1a0a', 'hex'),
    'cover PNG signature',
  )
  console.log('Verified static assets, offline page parity, network policies and inline script hashes.')

  checkAdapter(converter, join(scratch, 'adapter'))
  console.log('Packaged adapter produced both expected CSVs and rejected line 4.')
  checkCli(offline, join(scratch, 'edition'))
  console.log(
    'Packaged CLI verified the six demo CSVs and monthly comparison (1 added, 0 lost, 1 stable).',
  )
}

const scratch = mkdtempSync(join(tmpdir(), 'subnet-books-release-'))
try {
  check(scratch)
} catch (error) {
  console.error('Release check failed:', error.message)
  process.exitCode = 1
} finally {
  rmSync(scratch, { recursive: true, force: true })
}
