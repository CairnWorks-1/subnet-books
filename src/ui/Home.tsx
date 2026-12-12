import {
  ArrowDown,
  ArrowRight,
  ArrowUpRight,
  ArrowsLeftRight,
  BookOpen,
  CheckSquareOffset,
  Coins,
  DownloadSimple,
  FileArrowUp,
  FileCsv,
  Fingerprint,
  GearFine,
  LockKey,
  Play,
  WarningCircle,
} from '@phosphor-icons/react'
import { useState, type DragEvent } from 'react'
import { businessURL, guides, sourceURL } from '../config'
import { Folio } from './Folio'
import { External, Modal } from './common'
import { downloadExamples } from '../export/client'

interface HomeProps {
  choose: () => void
  demo: (index?: number) => void
  onDrop: (files: File[]) => void
  onGuide: () => void
}
export function Home({ choose, demo, onDrop, onGuide }: HomeProps) {
  const [over, setOver] = useState(false)
  function drag(e: DragEvent) {
    e.preventDefault()
    if (e.type === 'drop') {
      setOver(false)
      onDrop(Array.from(e.dataTransfer.files))
    } else setOver(true)
  }
  return (
    <main
      id="main"
      className="wrap"
      onDragOver={drag}
      onDrop={drag}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false)
      }}
    >
      <section className={'hero grid items-center ' + (over ? 'dragging' : '')}>
        <div className="intro">
          <div className="eyebrow inline-flex items-center gap-2.5">
            <span className="line-accent" />
            Local CSV checker
          </div>
          <h1>
            Find the gaps in your <span>Bittensor records.</span>
          </h1>
          <p>
            Bring Taostats reports together, compare them with CoinTracker and trace each difference
            back to its original row.
          </p>
          <div className="hero-actions flex flex-wrap items-center gap-3">
            <button className="btn primary large" onClick={choose}>
              <FileArrowUp weight="bold" />
              Choose CSV files
            </button>
            <button className="btn large" onClick={() => demo()}>
              <Play weight="fill" className="small-icon" />
              Try example
            </button>
          </div>
          <div className="hero-hint flex items-center gap-2">
            <LockKey weight="bold" />
            Files stay on this device. No wallet connection.
          </div>
        </div>
        <button
          className="art"
          onClick={choose}
          aria-label="Select Taostats and optional CoinTracker CSV files"
        >
          <Folio />
          <span className="dropcaption">
            <ArrowDown weight="bold" />
            {over ? 'Release to review files' : 'or drop your CSV files here'}
          </span>
        </button>
        {over && (
          <div className="overlay-drop">
            <FileCsv size={44} />
            <strong>Drop CSV files to begin</strong>
          </div>
        )}
      </section>
      <section className="preview-section" aria-labelledby="preview-title">
        <div className="flex items-end justify-between gap-4 mb-4">
          <div>
            <h2 id="preview-title">Example review</h2>
            <p className="meta mt-1.5">
              6 synthetic files <span aria-hidden>·</span> 58 rows <span aria-hidden>·</span> 4 findings
            </p>
          </div>
          <button className="link" onClick={() => demo()}>
            Open review <ArrowRight weight="bold" />
          </button>
        </div>
        <div className="preview panel">
          <div className="preview-row heading" aria-hidden="true">
            <span>Finding</span>
            <span>Source</span>
            <span>Amount</span>
            <span />
          </div>
          {[
            { t: 'Registration debit unmatched', s: 'Taostats', amt: '0.72 TAO', I: WarningCircle },
            {
              t: 'Other side of swap not found',
              s: 'Taostats',
              amt: '0.413676532 TAO',
              I: ArrowsLeftRight,
            },
            { t: 'Source price unavailable', s: 'Taostats', amt: '38.2417 SN19', I: Coins },
            {
              t: 'Root token needs confirmation',
              s: 'CoinTracker',
              amt: '0.00971235 ALPHA0',
              I: Fingerprint,
            },
          ].map(({ t, s, amt, I }, i) => (
            <button key={t} className="preview-row" onClick={() => demo(i)}>
              <span className="preview-name flex items-center gap-3">
                <span className={'example-icon ' + (i < 2 ? 'warm-icon' : '')}>
                  <I weight="regular" />
                </span>
                {t}
              </span>
              <span className="source-label">{s}</span>
              <span className="amount">{amt}</span>
              <ArrowUpRight className="row-arrow" />
            </button>
          ))}
        </div>
        <div className="preview-under flex gap-x-7 gap-y-3 flex-wrap">
          <button className="text-link" onClick={downloadExamples}>
            <DownloadSimple />
            Download example CSVs
          </button>
          <button className="text-link" onClick={onGuide}>
            <BookOpen />
            How to export your files
          </button>
        </div>
      </section>
      <section className="after grid md:grid-cols-[1.1fr_1fr] gap-6 md:gap-16">
        <div>
          <span className="eyebrow">From the workbook</span>
          <h2>What happened to the registration cost?</h2>
        </div>
        <div>
          <p>
            A network fee and a registration debit can occur together. See how to check each line
            separately, even when the two exports disagree.
          </p>
          <External className="link mt-3" href="./registration-check.html">
            Read the worked example <ArrowUpRight />
          </External>
        </div>
      </section>
      <section className="offer flex flex-wrap gap-4 items-center justify-between">
        <div className="flex items-start sm:items-center gap-3.5">
          <GearFine size={26} className="mt-0.5 shrink-0" />
          <div>
            <h3>Need a different CSV format?</h3>
            <p className="meta mt-1">Cairn Works offers custom import work from US$125.</p>
          </div>
        </div>
        <External href={businessURL()} className="btn secondary">
          Discuss a format <ArrowUpRight />
        </External>
      </section>
    </main>
  )
}

export function Guide({ close, privacy = false }: { close: () => void; privacy?: boolean }) {
  return (
    <Modal title={privacy ? 'Privacy & limits' : 'How it works'} onClose={close} wide>
      <div className="prose">
        {!privacy && (
          <>
            <h3>1. Download your Taostats reports</h3>
            <p>
              Check your plan’s available history. Choose one wallet and a date range. Export the TAO
              report and a CSV for each active subnet over the same period. Keep the original column
              headings and UTC times. Choose the extracted CSVs together.
            </p>
            <External className="link" href={guides.tao}>
              Taostats instructions <ArrowUpRight />
            </External>
            <h3>2. Add CoinTracker history if you have it</h3>
            <p>
              Download a CSV from <strong>Transactions</strong> filtered to the same wallet and dates.
              Use the history export with Date and Type. For long histories, use non-overlapping date
              ranges of up to 10,000 transactions each. The eight-column template for adding
              transactions is a different format.
            </p>
            <External className="link" href={guides.tracker}>
              CoinTracker instructions <ArrowUpRight />
            </External>
            <p>
              If the history contains several wallet labels for one Taostats coldkey, choose the
              corresponding label when prompted. For a single label, turn on the wallet filter in
              Matching options to omit unassigned history. Transfers with two different labels stay open
              for manual review.
            </p>
            <h3>3. Review each finding</h3>
            <p>
              Inspect the original lines, keep notes and export an Excel workbook. With Taostats alone
              you can still check for unmatched swap entries, missing prices and repeated records.
            </p>
            <button className="link" onClick={downloadExamples}>
              <DownloadSimple />
              Get the example CSVs
            </button>
          </>
        )}
        <h3>What a candidate link means</h3>
        <p>
          We check direction, asset and exact quantity at the coarser recorded UTC time. When one export
          only has minutes, a unique candidate within that minute can qualify. A date on its own never
          qualifies. Fee fields are checked separately.
        </p>
        <p>
          Wallet labels may differ between services. You must select the same wallet and date range
          yourself. A matching amount does not establish the identity of an on-chain transaction.
          Ambiguous rows stay open for review. After a correction, locate the original row by UTC time,
          asset, direction and quantity. Compare its links and totals again. A missing row can also make
          a finding disappear.
        </p>
        <p>
          For two sides of a Taostats swap we also require reciprocal assets, the same wallet, network,
          block and extrinsic ID, compatible times and opposing directions. ALPHA0 stays separate from
          TAO.
        </p>
        <h3>What stays private</h3>
        <p>
          File contents and notes are processed in memory in this tab. The checker has no analytics, no
          account, no remote pricing calls and no wallet connector. The web host receives ordinary page
          requests. External links and the separate project inquiry form have their own network access.
        </p>
        <p>
          Resetting the review or reloading clears your work from the app. Files you save or print
          remain on your device. Even redacted workbooks expose amounts, assets and times. Review them
          before sharing.
        </p>
        <h3>What the checks cannot establish</h3>
        <p>
          Missing files, filters, rounded times and differences in labeling can produce unmatched
          entries. Subnet Books cannot establish completeness, reconstruct missing data, verify market
          prices or calculate what you owe. It makes no edits to any service or original file.
        </p>
        <p>
          Use UTF-8 CSVs up to 256 files, 36 MiB combined and 150,000 data rows. Large workbooks may
          need a desktop. Verified with synthetic examples and published formats. Live exports can vary.
        </p>
        <p>
          Subnet Books is independent of Taostats, CoinTracker and Bittensor. It is a record review
          tool. Consult a qualified professional for tax decisions.
        </p>
        <div className="flex flex-wrap justify-between items-center gap-3 pt-4">
          <External className="link" href={sourceURL}>
            Inspect the source <ArrowUpRight />
          </External>
          <button onClick={close} className="btn primary">
            <CheckSquareOffset />
            Got it
          </button>
        </div>
      </div>
    </Modal>
  )
}
