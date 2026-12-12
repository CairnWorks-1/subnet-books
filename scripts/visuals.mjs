// Run "npm run dev -- --port 4927" in a separate terminal. Requires Chrome.
// Playwright is only a capture tool. It can live outside the project.
// tools=$(mktemp -d)
// npm install --prefix "$tools" playwright
// NODE_PATH="$tools/node_modules" node scripts/visuals.mjs
import { writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'

const { chromium } = createRequire(import.meta.url)('playwright')
const origin = 'http://127.0.0.1:4927/'

async function cover(browser) {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 } })
  await page.goto(origin)
  await page.locator('.folio').waitFor()

  // Use the live logo, Folio SVG, fonts and colour variables from the home page.
  await page.evaluate(() => {
    const brand = document.querySelector('header .brand')
    const art = document.querySelector('.folio')
    const copy = document.createElement('section')
    copy.innerHTML = `
      <h1>Find gaps in your<br><span>Bittensor records.</span></h1>
      <p>Compare Taostats and CoinTracker<br>CSV files on your device.</p>
    `
    document.body.replaceChildren(brand, art, copy)
  })
  await page.addStyleTag({
    content: `
      body {
        position: relative;
        height: 630px;
        overflow: hidden;
        background: linear-gradient(90deg, var(--paper) 43%, #e7f2e9);
      }
      .brand { position: absolute; left: 74px; top: 105px; font-size: 37px; gap: 14px }
      .brand svg { width: 54px; height: 54px }
      .folio { position: absolute; left: 541px; top: 60px; width: 725px; max-height: none }
      section { position: absolute; left: 78px; top: 236px }
      h1 { font-size: 69px; line-height: 1.07; font-weight: 580; letter-spacing: -.055em }
      h1 span { color: var(--green) }
      p {
        margin: 37px 0 0 3px;
        color: var(--sub);
        font-size: 28px;
        line-height: 1.35;
        font-weight: 435;
        letter-spacing: -.024em;
      }
    `,
  })
  await page.evaluate(() => document.fonts.ready)
  return page.screenshot()
}

async function review(browser) {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 1024 },
    deviceScaleFactor: 2,
    reducedMotion: 'reduce',
  })
  await page.goto(origin + '?demo=1')
  await page.getByText('Synthetic example', { exact: true }).waitFor()
  await page.locator('.detail .evidence').first().waitFor()
  await page.evaluate(() => document.fonts.ready)

  // Include all of the source evidence and guidance, ending just before the notes editor.
  const height = await page
    .locator('.decide')
    .evaluate((el) => Math.floor(el.getBoundingClientRect().y) - 4)
  await page.setViewportSize({ width: 1280, height })
  return page.screenshot()
}

const browser = await chromium.launch({ channel: 'chrome' })
try {
  // Finish both captures before changes under public/ trigger a dev server reload.
  const images = { 'public/cover.png': await cover(browser), 'docs/review.png': await review(browser) }
  for (const [file, png] of Object.entries(images)) {
    await writeFile(new URL('../' + file, import.meta.url), png)
    console.log(file, png.readUInt32BE(16), '×', png.readUInt32BE(20), png.length, 'bytes')
  }
} finally {
  await browser.close()
}
