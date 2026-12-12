import {
  readFileSync as read,
  writeFileSync as write,
  mkdirSync,
  rmSync,
  readdirSync,
  copyFileSync,
  existsSync,
} from 'node:fs'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { build } from 'esbuild'
import { strToU8, zipSync } from 'fflate'
import QRCode from 'qrcode'

const site = 'https://subnet-books.cairnworks.here.now'
const source = 'https://github.com/CairnWorks-1/subnet-books'
const contact = 'cairnworks-projects-ec178e@5c353e.inboxapi.ai'
const text = (path) => read(path, 'utf8')
const receipt = JSON.parse(text('site/receipt.json'))
if (
  receipt.network !== 'Base' ||
  receipt.chainId !== 8453 ||
  receipt.asset !== 'USDC' ||
  receipt.token !== '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913' ||
  !/^0x[a-fA-F0-9]{40}$/.test(receipt.recipient)
)
  throw new Error('Invalid public support metadata')
const sha = (value, format = 'hex') => createHash('sha256').update(value).digest(format)
const fonts =
  text('site/info.css') +
  '\n@font-face{font-family:Geist;src:url(data:font/woff2;base64,' +
  read('node_modules/@fontsource-variable/geist/files/geist-latin-wght-normal.woff2').toString(
    'base64',
  ) +
  ') format("woff2");font-weight:100 900;font-display:swap}'
const brand =
  '<svg aria-hidden="true" viewBox="0 0 36 36"><path fill="#1c7457" d="M3 11.5 19.5 3 33 9.8 16.4 18.4ZM3 14.9 16.4 21.8 33 13.2V18L16.4 26.6 3 19.7ZM3 23.1 16.4 30 33 21.4V25.6L16.4 34.2 3 27.3Z"/></svg>'
const manifest = 'dist/.herenow/data.json'
mkdirSync('dist/.herenow', { recursive: true })
copyFileSync('public/.herenow/data.json', manifest)
const packages = [
  'react',
  'react-dom',
  'scheduler',
  '@phosphor-icons/react',
  'fflate',
  'big.js',
  '@fontsource-variable/geist',
  '@fontsource-variable/geist-mono',
  'tailwindcss',
  'qrcode',
]
const licenses =
  packages
    .map((name) => {
      const dir = 'node_modules/' + name + '/'
      const ln = readdirSync(dir).find((p) => /^licen[cs]e(\..*)?$/i.test(p))
      if (!ln) throw new Error('License missing for ' + name)
      return (
        name + ' ' + JSON.parse(text(dir + 'package.json')).version + '\n\n' + text(dir + ln).trim()
      )
    })
    .join('\n\n' + '-'.repeat(70) + '\n\n') + '\n'
const license = text('LICENSE')
const credits =
  '<template id="third-party-notices">' +
  (license + '\n' + licenses).replaceAll('&', '&amp;').replaceAll('<', '&lt;') +
  '</template>'
const csp = (js, network = false) => {
  const hash = sha(js.replaceAll('\r\n', '\n'), 'base64')
  const policy =
    "default-src 'none'; script-src 'sha256-" +
    hash +
    "'; style-src 'unsafe-inline'; worker-src blob: data:; font-src data:; img-src data: blob:; connect-src " +
    (network ? "'self'" : "'none'") +
    "; form-action 'none'; base-uri 'none'; frame-src 'none'; object-src 'none'"
  return '<meta http-equiv="Content-Security-Policy" content="' + policy + '">'
}
const inject = (template, needle, replacement) => {
  if (!template.includes(needle)) throw new Error('Missing template marker ' + needle)
  return template.replace(needle, () => replacement)
}
const page = text('dist/index.html')
const [scriptTag, scriptPath] =
  page.match(/<script type="module" crossorigin src="\.\/(assets\/[^"]+\.js)"><\/script>/) ?? []
const [cssTag, cssPath] =
  page.match(/<link rel="stylesheet" crossorigin href="\.\/(assets\/[^"]+\.css)">/) ?? []
if (!scriptTag || !cssTag) throw new Error('Unexpected Vite asset layout')
const script = text('dist/' + scriptPath).replace(/<\/script/gi, '<\\/script')
const css = text('dist/' + cssPath)
if (/url\((?![ '"]*data:)/.test(css)) throw new Error('External CSS resource')
let html = inject(page, cssTag, '<style>' + css + '</style>')
html = inject(html, scriptTag, '<script type="module">' + script + '</script>')
html = inject(html, '<meta charset="UTF-8">', '<meta charset="UTF-8">\n  ' + csp(script))
html = inject(html, '</body>', credits + '\n</body>')
write('dist/index.html', html)
// Vite split output is internal staging. Only the self-contained edition ships.
rmSync('dist/assets', { recursive: true, force: true })

function previewCSV(file) {
  return text('examples/adapter-proof/expected/' + file + '.csv')
    .trimEnd()
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
}

const qr = await QRCode.toString(receipt.recipient, {
  type: 'svg',
  errorCorrectionLevel: 'M',
  margin: 3,
  color: { dark: '#162a20', light: '#ffffff' },
})
for (const [file, title, description] of [
  ['support', 'Support Subnet Books', 'Voluntary support for the free, open-source checker.'],
  [
    'studio',
    'Request a custom CSV import',
    'Request an offline adapter for a new CSV format from Cairn Works.',
  ],
]) {
  const body = text('site/' + file + '.html')
    .replace('<!--QR-->', () => qr)
    .replaceAll('{{ADDRESS}}', receipt.recipient)
    .replaceAll('{{EMAIL}}', contact)
    .replace('{{MOVEMENTS}}', () => previewCSV('converted'))
    .replace('{{REJECTED}}', () => previewCSV('errors'))
  const js = text('site/' + file + '.js')
  const output =
    '<!doctype html><html lang="en"><head><meta charset="UTF-8">' +
    csp(js, file === 'studio') +
    '<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer">' +
    '<meta name="description" content="' +
    description +
    '"><link rel="canonical" href="' +
    site +
    '/' +
    file +
    '.html">' +
    '<title>' +
    title +
    ' · Cairn Works</title><style>' +
    fonts +
    '</style></head><body>' +
    '<header><div class="bar"><a class="brand" href="./">' +
    brand +
    'Subnet Books</a><a class="back" href="./">Back to checker</a></div></header>' +
    '<main class="box">' +
    body +
    '</main><footer class="foot"><span>Subnet Books by Cairn Works</span><a href="' +
    source +
    '" rel="noopener noreferrer">Open source on GitHub</a></footer>' +
    '<script type="module">' +
    js +
    '</script>' +
    credits +
    '</body></html>'
  write('dist/' + file + '.html', output)
}

const examples = await build({
  entryPoints: ['src/data/sample.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false,
})
const { sample } = await import(
  'data:text/javascript;base64,' + Buffer.from(examples.outputFiles[0].contents).toString('base64')
)
const readme =
  'Subnet Books ' +
  JSON.parse(text('package.json')).version +
  '\n\nUnzip this folder and open Subnet Books.html in a modern desktop browser.\nNo network or wallet connection is required. The example files are fictional.\nUse examples/ together for the six-file review. For a second exercise, open monthly-review/README.md.\nThe checker compares records only. Keep original CSVs for verification.\nReview workbook contents before sharing them. Notes files are plain text.\n\nCommand line with Node.js 22.12+ or newer\n  node subnet-books.mjs --sample\n  node subnet-books.mjs --help\n\nSource and updates\n' +
  source +
  '\n'
const bundle = await build({
  entryPoints: ['cli/subnet-books.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false,
  target: 'node22.12',
  legalComments: 'inline',
})
const cli = bundle.outputFiles[0].contents
const offline = html.replace('<a href="./subnet-books.zip">Download the offline edition</a> · ', '')
const release = 'out/release'
mkdirSync(release, { recursive: true })
write(release + '/subnet-books.mjs', cli)
// Build the sample using the exact CLI artifact that will ship.
function sampleWorkbook() {
  const dir = mkdtempSync('out/sample-')
  try {
    const path = dir + '/example.xlsx'
    const result = JSON.parse(
      execFileSync(
        process.execPath,
        [release + '/subnet-books.mjs', '--sample', '--json', '--workbook', path],
        { encoding: 'utf8' },
      ),
    )
    if (
      !result.sample ||
      result.rows.total !== 58 ||
      result.findings.check !== 2 ||
      result.findings.review !== 2 ||
      result.links.coinTrackerLinks !== 28 ||
      result.links.swapPairs !== 4
    )
      throw new Error('Update or verify the sample handoff')
    return read(path)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
const xlsx = sampleWorkbook()
write(release + '/subnet-books-example.xlsx', xlsx)
const asFiles = (folder, files, prefix = '') =>
  Object.fromEntries(files.map((file) => [prefix + file, new Uint8Array(read(folder + '/' + file))]))
const include = {
  'Subnet Books example.xlsx': xlsx,
  'Subnet Books.html': strToU8(offline),
  'subnet-books.mjs': cli,
  'READ ME.txt': strToU8(readme),
  'CLI.md': strToU8(text('cli/README.md')),
  'Example walkthrough.md': strToU8(text('docs/example.md')),
  'registration-check.html': strToU8(
    text('dist/registration-check.html')
      .replaceAll('href="./?demo=1"', 'href="./Subnet%20Books.html?demo=1"')
      .replaceAll('href="./"', 'href="./Subnet%20Books.html"'),
  ),
  'LICENSE.txt': strToU8(license),
  'Third-party notices.txt': strToU8(licenses),
  ...Object.fromEntries(sample.map((f) => ['examples/' + f.name, strToU8(f.text)])),
  ...asFiles(
    'examples/monthly-review',
    ['README.md', 'taostats.csv', 'history-before.csv', 'history-corrected.csv', 'verify.mjs'],
    'monthly-review/',
  ),
}
// Allowlist public examples. A checkout may also contain local input files.
const zip = (files) => zipSync(files, { level: 8, mtime: new Date(2026, 11, 13, 0, 0, 0) })
const archive = zip(include)
const adapter = zip(
  asFiles('examples/adapter-proof', [
    'README.md',
    'LICENSE',
    'example.csv',
    'convert.mjs',
    'convert.test.mjs',
    'expected/converted.csv',
    'expected/errors.csv',
  ]),
)
write('dist/adapter-proof.zip', adapter)
write(release + '/adapter-proof.zip', adapter)
write('dist/subnet-books.zip', archive)
write(release + '/subnet-books.zip', archive)
const staticSite = zip(
  asFiles('dist', ['index.html', 'registration-check.html', 'subnet-books.zip', 'cover.png']),
)
write(release + '/subnet-books-static.zip', staticSite)
write(
  release + '/SHA256SUMS',
  sha(archive) +
    '  subnet-books.zip\n' +
    sha(cli) +
    '  subnet-books.mjs\n' +
    sha(xlsx) +
    '  subnet-books-example.xlsx\n' +
    sha(adapter) +
    '  adapter-proof.zip\n' +
    sha(staticSite) +
    '  subnet-books-static.zip\n',
)
write(
  'dist/sitemap.xml',
  '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
    ['/', '/registration-check.html', '/studio.html', '/support.html', '/walkthrough.html']
      .map((p) => '<url><loc>' + site + p + '</loc></url>')
      .join('') +
    '</urlset>\n',
)
write('dist/robots.txt', 'User-agent: *\nAllow: /\nSitemap: ' + site + '/sitemap.xml\n')
console.log(
  'Checker size ' +
    Buffer.byteLength(html) +
    ' bytes. Offline package ' +
    archive.byteLength +
    ' bytes.',
)
console.log('SHA-256 ' + sha(archive))
if (!existsSync('dist/cover.png')) console.warn('Add the share image before production launch.')
