import { useMemo, useRef, useState, useEffect } from 'react'
import {
  ArrowRight,
  CaretDown,
  CheckCircle,
  ClipboardText,
  DownloadSimple,
  ArrowsLeftRight,
  FileArrowUp,
  Files,
  FolderOpen,
  Info,
  ListChecks,
  Scales,
  Table,
  UploadSimple,
  Warning,
  WarningCircle,
} from '@phosphor-icons/react'
import type { Decision, Decisions, Finding, Report, Row } from '../engine/model'
import { External, Modal, Notice, plural } from './common'
import {
  Empty,
  Evidence,
  PageNav,
  RowDialog,
  RowList,
  Sources,
  Totals,
  rowIndex,
  type Index,
} from './Rows'
import { downloadExamples, parseNotes, saveNotes } from '../export/client'
import { ScopeNotice } from './Wallet'

interface ReviewProps {
  report: Report
  demo: boolean
  startIndex: number
  changeFiles: () => void
  changeWallet: () => void
  compareUpdate: () => void
  openExport: () => void
  decisions: Decisions
  updateDecisions: (d: Decisions) => void
  mapping: boolean
}
const choice: Record<Decision, string> = {
  open: 'Open',
  'follow-up': 'Follow up',
  explained: 'Explained',
}
const tabs = [
  ['findings', 'Findings', ListChecks],
  ['rows', 'All rows', Table],
  ['totals', 'Totals', Scales],
  ['files', 'Files', Files],
] as const
type Section = (typeof tabs)[number][0]
const statusOf = (f: Finding, d: Decisions) => d[f.id]?.status || 'open'

function Findings({
  report,
  index,
  decisions,
  updateDecisions,
  selectedId,
  select,
  inspect,
}: {
  report: Report
  index: Index
  decisions: Decisions
  updateDecisions: (data: Decisions) => void
  selectedId: string
  select: (id: string) => void
  inspect: (row: Row) => void
}) {
  const [filter, setFilter] = useState('all')
  const length = 10
  const [page, setPage] = useState(() =>
    Math.max(0, Math.floor(report.findings.findIndex((f) => f.id === selectedId) / length)),
  )
  const ref = useRef<HTMLElement>(null)
  const list =
    filter === 'all'
      ? report.findings
      : report.findings.filter((f) => statusOf(f, decisions) === filter)
  const pageIndex = Math.min(page, Math.max(Math.ceil(list.length / length) - 1, 0))
  const items = list.slice(pageIndex * length, (pageIndex + 1) * length)
  const current = items.find((f) => f.id === selectedId) ?? items[0]
  const decision = current ? (decisions[current.id] ?? { status: 'open' as const, note: '' }) : null
  const update = (delta: Partial<Decisions[string]>) => {
    if (!decision) return
    const next = { ...decisions, [current.id]: { ...decision, ...delta } }
    if (!next[current.id].note && next[current.id].status === 'open') delete next[current.id]
    updateDecisions(next)
  }
  const [evPage, setEvPage] = useState(0)
  const linked = current ? Math.min(evPage, Math.max(0, Math.ceil(current.refs.length / 7) - 1)) : 0
  const at = list.indexOf(current)
  const jump = (pos: number) => {
    if (pos < 0 || pos >= list.length) return
    setPage(Math.floor(pos / length))
    select(list[pos].id)
    setEvPage(0)
    if (matchMedia('(max-width: 899px)').matches && ref.current)
      ref.current.scrollIntoView({ block: 'start' })
  }
  if (!report.findings.length)
    return (
      <div className="panel clean-state">
        <CheckCircle weight="duotone" size={44} />
        <h2>No findings in these files</h2>
        <p>
          Check that the exports cover the same wallet, dates and subnets. A clean review cannot prove
          the history is complete or establish token prices. After a correction, make sure the original
          movement still appears in Totals and check its links in the workbook.
        </p>
      </div>
    )
  return (
    <div className="findings-grid">
      <section className="panel queue self-start">
        <div className="queue-heading flex flex-wrap gap-2 items-center justify-between">
          <h3>Review queue</h3>
          <select
            value={filter}
            aria-label="Filter findings"
            className="filter"
            onChange={(e) => {
              setFilter(e.target.value)
              setPage(0)
              setEvPage(0)
            }}
          >
            <option value="all">All statuses</option>
            {Object.entries(choice).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </div>
        {items.length === 0 ? (
          <Empty>
            No findings with this status.{' '}
            <button className="link" onClick={() => setFilter('all')}>
              Show all
            </button>
          </Empty>
        ) : (
          items.map((f, i) => {
            const state = statusOf(f, decisions),
              active = f === current
            const Icon =
              state === 'explained'
                ? CheckCircle
                : f.severity === 'check'
                  ? Warning
                  : f.severity === 'review'
                    ? WarningCircle
                    : Info
            return (
              <button
                key={f.id}
                onClick={() => jump(i + pageIndex * length)}
                aria-pressed={active}
                className={'queue-item ' + (active ? 'current' : '')}
              >
                <span className={'q-icon ' + (state === 'explained' ? 'done' : f.severity)}>
                  <Icon weight="duotone" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="q-title">{f.title}</span>
                  <span className="q-meta">
                    <span className="mono">{f.id}</span> · {choice[state]} ·{' '}
                    {plural(f.refs.length, 'row')}
                  </span>
                </span>
                <ArrowRight className="q-end" />
              </button>
            )
          })
        )}
        <PageNav
          count={list.length}
          page={pageIndex}
          length={length}
          change={(n) => {
            setPage(n)
            select(list[n * length].id)
            setEvPage(0)
          }}
        />
      </section>
      {current && decision && (
        <article className="panel detail self-start" ref={ref}>
          <div className="flex flex-wrap gap-3 items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <span className="mono meta">{current.id}</span>
              <span className={'flag ' + current.severity}>
                {current.severity === 'check'
                  ? 'Check source'
                  : current.severity === 'review'
                    ? 'Review'
                    : 'For context'}
              </span>
            </div>
            {at + 1 < list.length && (
              <button className="link" onClick={() => jump(at + 1)}>
                Next <ArrowRight />
              </button>
            )}
          </div>
          <h2 className="mb-2">{current.title}</h2>
          <p className="description">{current.detail}</p>
          {current.refs.length > 0 && (
            <div className="evidence-list">
              <h3>Source evidence</h3>
              {current.refs.slice(linked * 7, (linked + 1) * 7).map((id, i) => {
                const row = index.rows.get(id)
                return row ? (
                  <Evidence key={id + ':' + i} row={row} index={index} open={inspect} />
                ) : null
              })}
              <PageNav count={current.refs.length} page={linked} length={7} change={setEvPage} />
            </div>
          )}
          <div className="next-step">
            <strong>What to check</strong>
            <p>{current.next}</p>
            {current.code === 'registration' &&
              current.refs.some((id) => {
                const r = index.rows.get(id)
                return r?.origin === 'taostats' && r.action === 'burned_register'
              }) && (
                <External href="./registration-check.html" className="link mt-2">
                  See a worked example <ArrowRight />
                </External>
              )}
          </div>
          <div className="decide">
            <label className="strong-label" htmlFor="note">
              Review note <span className="meta">(private)</span>
            </label>
            <textarea
              id="note"
              value={decision.note}
              maxLength={1000}
              spellCheck={false}
              autoComplete="off"
              rows={2}
              placeholder="Add context for the full workbook…"
              onChange={(e) => update({ note: e.target.value })}
            />
            <div className="my-2 flex items-center flex-wrap justify-between gap-3">
              <span className="strong-label" id="choice-label">
                Status
              </span>
              <div className="segment" role="group" aria-labelledby="choice-label">
                {(Object.keys(choice) as Decision[]).map((k) => (
                  <button
                    key={k}
                    className={decision.status === k ? 'marked' : ''}
                    aria-pressed={decision.status === k}
                    onClick={() => update({ status: k })}
                  >
                    {choice[k]}
                  </button>
                ))}
              </div>
            </div>
            <p className="meta">Changes stay in this tab. Save a notes file before you close it.</p>
          </div>
        </article>
      )}
    </div>
  )
}
export function Review({
  report,
  demo,
  startIndex,
  changeFiles,
  changeWallet,
  compareUpdate,
  openExport,
  decisions,
  updateDecisions,
  mapping,
}: ReviewProps) {
  const index = useMemo(() => rowIndex(report), [report])
  const [section, show] = useState<Section>('findings')
  const [row, inspect] = useState<Row | null>(null)
  const [file, setFile] = useState('')
  const [selectedId, select] = useState(report.findings[startIndex]?.id ?? '')
  const [reset, setReset] = useState(0)
  const [message, setMessage] = useState('')
  const [restoring, setRestoring] = useState<Decisions | null>(null)
  const notes = useRef<HTMLInputElement>(null)
  const counts = useMemo(() => {
    let excluded = 0,
      candidates = 0
    for (const r of report.rows) if (r.excluded) excluded++
    for (const t of report.ties) if (t.type !== 'swap') candidates++
    return { excluded, candidates, swaps: report.ties.length - candidates }
  }, [report])
  const open = report.findings.filter((f) => statusOf(f, decisions) !== 'explained').length
  const tracker = report.sources.some((s) => s.origin === 'cointracker')
  const request = useRef(0)
  useEffect(
    () => () => {
      request.current++
    },
    [],
  )
  const restore = async (f: File) => {
    const id = ++request.current
    try {
      if (f.size > 4_194_304) throw new Error('Select a notes file up to 4 MiB.')
      const data = await parseNotes(await f.text(), report)
      if (request.current !== id) return
      if (Object.keys(decisions).length) setRestoring(data)
      else {
        updateDecisions(data)
        setMessage('Notes restored for this review.')
      }
    } catch (e) {
      if (request.current === id)
        setMessage(e instanceof Error ? e.message : 'Cannot restore this file.')
    }
  }
  return (
    <main id="main" className="wrap review">
      <div className="review-top flex items-end justify-between flex-wrap gap-x-5 gap-y-5">
        <div>
          <div className="flex gap-3 items-center mb-2">
            <p className="eyebrow">{demo ? 'Synthetic example' : 'Local review'}</p>
            <span className="meta">
              {plural(report.sources.length, 'file')} · {plural(report.rows.length, 'row')}
            </span>
          </div>
          <h1>{demo ? 'Example review' : 'Your review'}</h1>
        </div>
        <div className="review-actions flex flex-wrap gap-2.5">
          <button onClick={changeFiles} className="btn">
            <FileArrowUp />
            {demo ? 'Use your files' : 'Edit files'}
          </button>
          {tracker &&
            !report.findings.some((f) =>
              ['empty-source', 'scope', 'tracker-wallet', 'empty-tracker'].includes(f.code),
            ) && (
              <button className="btn compare-action" onClick={compareUpdate}>
                <ArrowsLeftRight />
                Compare update
              </button>
            )}
          <button className="btn primary" onClick={openExport}>
            <DownloadSimple />
            Export workbook
          </button>
        </div>
      </div>
      <div className="review-summary grid grid-cols-2 md:grid-cols-4">
        <div>
          <span>Needs attention</span>
          <strong>{open.toLocaleString('en-US')}</strong>
          <small>of {plural(report.findings.length, 'finding')}</small>
        </div>
        <div>
          <span>Paired swaps</span>
          <strong>{counts.swaps.toLocaleString('en-US')}</strong>
          <small>in Taostats</small>
        </div>
        <div>
          <span>History candidates</span>
          <strong>{tracker ? counts.candidates.toLocaleString('en-US') : '—'}</strong>
          <small>{tracker ? 'individual amounts' : 'no CoinTracker file'}</small>
        </div>
        <div>
          <span>Excluded rows</span>
          <strong>{counts.excluded.toLocaleString('en-US')}</strong>
          <small>kept as evidence</small>
        </div>
      </div>
      {report.scope && <ScopeNotice scope={report.scope} onChange={changeWallet} />}
      {!tracker && (
        <div className="quiet-notice">
          <Info />
          <span>
            Taostats checks only. Add CoinTracker transaction history to compare costs, income and fees.
          </span>
        </div>
      )}
      {mapping && (
        <div className="quiet-notice">
          <Info />
          <span>Numbered ALPHA matching is on. ALPHA0 remains separate.</span>
        </div>
      )}
      {report.findings.some((f) =>
        ['scope', 'tracker-wallet', 'empty-tracker', 'empty-source'].includes(f.code),
      ) && (
        <div className="quiet-notice">
          <Warning />
          <span>History comparison paused. Check the wallet selection and any excluded rows.</span>
        </div>
      )}
      <div className="work-nav flex items-center flex-wrap justify-between gap-4">
        <nav aria-label="Review sections" className="work-tabs">
          {tabs.map(([name, label, Icon]) => (
            <button
              key={name}
              aria-pressed={section === name}
              className={section === name ? 'selected' : ''}
              onClick={() => {
                show(name)
                setFile('')
              }}
            >
              <Icon />
              {label}
            </button>
          ))}
        </nav>
        <details className="notes-menu">
          <summary>
            <ClipboardText />
            Review files <CaretDown />
          </summary>
          <div
            className="panel menu"
            onClick={(e) => e.currentTarget.parentElement?.removeAttribute('open')}
          >
            <button
              onClick={() =>
                void saveNotes(report, decisions).catch(() => setMessage('Could not save notes.'))
              }
            >
              <DownloadSimple />
              Save private notes
            </button>
            <button onClick={() => notes.current?.click()}>
              <FolderOpen />
              Load notes
            </button>
            <button onClick={downloadExamples}>
              <Files />
              Example CSVs
            </button>
          </div>
        </details>
        <input
          hidden
          type="file"
          ref={notes}
          accept=".json,application/json"
          aria-label="Load private notes"
          onChange={(e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (f) void restore(f)
          }}
        />
      </div>
      {message && (
        <div className="mb-5">
          <Notice onDismiss={() => setMessage('')}>{message}</Notice>
        </div>
      )}
      {section === 'findings' && (
        <Findings
          key={reset}
          report={report}
          index={index}
          selectedId={selectedId}
          select={select}
          inspect={inspect}
          decisions={decisions}
          updateDecisions={updateDecisions}
        />
      )}
      {section === 'rows' && (
        <RowList rows={report.rows} index={index} open={inspect} file={file} setFile={setFile} />
      )}
      {section === 'totals' && <Totals report={report} />}
      {section === 'files' && (
        <Sources
          report={report}
          select={(v) => {
            setFile(v)
            show('rows')
          }}
        />
      )}
      <p className="limitations flex items-start gap-2">
        <Info size={17} className="shrink-0 mt-0.5" />
        Links are candidates based on the supplied files. They cannot confirm a transaction or prove
        that a history is complete. No live balances, tax calculations or price estimates.
      </p>
      {row && (
        <RowDialog
          key={row.id}
          row={row}
          close={() => inspect(null)}
          open={inspect}
          index={index}
          review={(id) => {
            select(id)
            show('findings')
            setReset((n) => n + 1)
            inspect(null)
          }}
        />
      )}
      {restoring && (
        <Modal title="Replace current notes?" onClose={() => setRestoring(null)}>
          <p className="description">
            This will replace the decisions and notes in this tab with the saved version.
          </p>
          <div className="modal-actions flex flex-wrap justify-end gap-3">
            <button onClick={() => setRestoring(null)} className="btn">
              Cancel
            </button>
            <button
              className="btn primary"
              onClick={() => {
                updateDecisions(restoring)
                setRestoring(null)
                setMessage('Notes restored for this review.')
              }}
            >
              <UploadSimple />
              Restore notes
            </button>
          </div>
        </Modal>
      )}
    </main>
  )
}
