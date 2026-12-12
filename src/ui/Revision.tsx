import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowRight,
  ArrowsLeftRight,
  FileArrowUp,
  FileCsv,
  LockKey,
  Info,
  X,
} from '@phosphor-icons/react'
import type { Decisions, Report, Row } from '../engine/model'
import type { UpdateResult } from '../engine/worker'
import { saveNotes } from '../export/client'
import { runJob } from '../jobs'
import { Modal, Notice, Progress, plural } from './common'
import { entry, eventName, PageNav, utc } from './Rows'

type Pick = File[] | 'demo'
type Completed = UpdateResult & { files: Pick }
type Props = {
  before: Report
  original: Pick
  decisions: Decisions
  close: () => void
  open: (files: File[], after: Report) => void
}

const titleFor = (action: string) =>
  action === 'burned_register'
    ? 'Miner registration'
    : action === 'subnet_registration_cost'
      ? 'Subnet registration'
      : eventName(action)

function Comparison({
  before,
  after,
  revision,
  example,
}: {
  before: Report
  after: Report
  revision: UpdateResult['revision']
  example: boolean
}) {
  const [page, setPage] = useState(0)
  const [view, setView] = useState<'all' | 'added' | 'lost'>('all')
  const length = 6
  const rows = useMemo(() => new Map(after.rows.map((row) => [row.id, row])), [after])
  const noLabels =
    !before.scope &&
    !before.rows.some(
      (r) => r.origin === 'cointracker' && !r.excluded && (r.sentWallet || r.receivedWallet),
    )
  const changes = useMemo(
    () => (view === 'all' ? revision.changes : revision.changes.filter((c) => c.kind === view)),
    [view, revision],
  )
  const stats = [
    ['New', revision.added],
    ['Lost', revision.lost],
    ['Still linked', revision.stable],
  ] as const
  return (
    <>
      <p className="description">
        {example
          ? 'The updated fictional history adds the 0.72 TAO registration debit to line 3. The original Taostats reports are unchanged.'
          : 'The original Taostats files match byte for byte. These counts show which source amounts gained or lost a CoinTracker candidate.'}
      </p>
      <div className="revision-stats">
        {stats.map(([label, count]) => (
          <div key={label}>
            <span className="meta">{label}</span>
            <strong>{count.toLocaleString('en-US')}</strong>
          </div>
        ))}
      </div>
      <p className="revision-head">
        <span>
          Findings <strong>{revision.beforeFindings.toLocaleString('en-US')}</strong>
          <ArrowRight aria-label="to" />
          <strong>{revision.afterFindings.toLocaleString('en-US')}</strong>
        </span>
        {revision.changes.length > length && (
          <select
            aria-label="Show changed links"
            className="control"
            value={view}
            onChange={(e) => {
              setView(e.target.value as typeof view)
              setPage(0)
            }}
          >
            <option value="all">All changes</option>
            <option value="added">New links</option>
            <option value="lost">Lost links</option>
          </select>
        )}
      </p>
      {noLabels && (
        <p className="sensitive mb-3">
          The histories lack wallet labels. Verify the accounts and UTC dates independently before
          relying on this comparison.
        </p>
      )}
      {changes.length > 0 ? (
        <div className="revision-items">
          {changes.slice(page * length, (page + 1) * length).map((change) => {
            const tao = rows.get(change.afterTao) as Row
            const added = change.kind === 'added'
            return (
              <div
                key={change.afterTao + '-' + change.type + '-' + change.kind}
                className="revision-item"
              >
                <div>
                  <span className={'flag ' + (added ? 'info' : 'review')}>
                    {added ? 'New' : 'Lost'}
                  </span>
                  <b className="wrap-any">{titleFor(tao.action)}</b>
                  <span className="mono wrap-any">{entry(tao)}</span>
                </div>
                <p>
                  {utc(tao)} · {change.type}
                </p>
                <p>
                  Taostats{' '}
                  {change.beforeTao === change.afterTao
                    ? change.afterTao
                    : change.beforeTao + ' → ' + change.afterTao}{' '}
                  · {added ? 'New' : 'Previous'} history{' '}
                  {added ? change.afterHistory : change.beforeHistory}
                </p>
              </div>
            )
          })}
          <PageNav page={page} count={changes.length} length={length} change={setPage} />
        </div>
      ) : (
        <p className="file-summary">
          No{' '}
          {view === 'all'
            ? 'changes in candidate coverage'
            : view === 'added'
              ? 'new links'
              : 'lost links'}
          . The two histories may still differ in other ways.
        </p>
      )}
      {example && (
        <div className="quiet-notice">
          <Info />
          <p>
            The 0.0001 TAO fee still has its own link from f1:5 to f6:3. The missing swap entry, price
            gap and root token question remain open.
          </p>
        </div>
      )}
      <p className="revision-help meta">
        “Still linked” means the source amount has a candidate in both histories. The matching row may
        change. Each reference shows the file number followed by the original line number. Check wallet,
        dates, filters and fees separately.
      </p>
    </>
  )
}

export function RevisionPanel({ before, original, decisions, close, open }: Props) {
  const [result, setResult] = useState<Completed | null>(null)
  const [files, setFiles] = useState<File[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [noteSaved, setNoteSaved] = useState(false)
  const reading = useRef<AbortController | null>(null)
  const browse = useRef<HTMLInputElement>(null)
  const example = original === 'demo'
  const modified = Object.keys(decisions).length > 0
  const count = before.sources.filter((s) => s.origin === 'taostats').length
  useEffect(() => () => reading.current?.abort(), [])
  const cancel = () => {
    reading.current?.abort()
    reading.current = null
    setBusy(false)
  }
  async function compare() {
    if (reading.current || (!example && !files.length)) return
    const c = new AbortController()
    reading.current = c
    setBusy(true)
    setError('')
    try {
      const next =
        original === 'demo'
          ? 'demo'
          : [...original.filter((_, i) => before.sources[i]?.origin === 'taostats'), ...files]
      const update = await runJob({ kind: 'compare', before, files: next }, c.signal)
      if (!c.signal.aborted) setResult({ ...update, files: next })
    } catch (e) {
      if (!c.signal.aborted)
        setError(
          e instanceof Error ? e.message : 'The comparison failed. Check your files and try again.',
        )
    } finally {
      if (reading.current === c) {
        reading.current = null
        setBusy(false)
      }
    }
  }
  return (
    <Modal
      key={result ? 'result' : 'input'}
      locked={busy}
      title={result ? 'What changed?' : example ? 'Try a corrected history' : 'Compare a new history'}
      sub={example ? 'Fictional example' : 'Compare update'}
      wide
      onClose={close}
    >
      {busy ? (
        <Progress cancel={cancel} />
      ) : (
        <>
          {result ? (
            <Comparison
              before={before}
              after={result.report}
              revision={result.revision}
              example={example}
            />
          ) : example ? (
            <div className="prose">
              <p>
                In the first download, CoinTracker line 3 only shows the 0.0001 TAO fee. The 0.72 TAO
                registration debit is unmatched.
              </p>
              <p>
                Try a second fictional download that includes both amounts. Compare it against the same
                five Taostats reports to see exactly which link changes.
              </p>
            </div>
          ) : (
            <>
              <p className="description">
                Choose only the replacement CoinTracker CSVs for the same wallet and UTC dates. We’ll
                reuse your {plural(count, 'Taostats file')} and check that their contents stayed the
                same.
              </p>
              <input
                hidden
                type="file"
                multiple
                ref={browse}
                accept=".csv,text/csv"
                aria-label="Replacement CoinTracker CSVs"
                onChange={(e) => {
                  if (e.target.files?.length) {
                    setFiles(Array.from(e.target.files))
                    setError('')
                  }
                  e.target.value = ''
                }}
              />
              <button className="picker w-full mt-5" onClick={() => browse.current?.click()}>
                <FileArrowUp size={23} />
                <strong>Choose replacement history</strong>
                <span>All periods · UTF-8 CSV</span>
              </button>
              {files.length > 0 && (
                <ol className="file-list mt-3">
                  {files.map((f, i) => (
                    <li key={i} className="flex gap-2 items-center">
                      <FileCsv size={18} />
                      <span className="truncate grow">{f.name}</span>
                      <button
                        className="icon-button"
                        aria-label={'Remove ' + f.name}
                        onClick={() => {
                          setFiles(files.filter((_, j) => j !== i))
                          setError('')
                        }}
                      >
                        <X size={14} />
                      </button>
                    </li>
                  ))}
                </ol>
              )}
              <p className="quiet-notice">
                <LockKey />
                Your current review and notes stay open until you choose to replace them. No files are
                uploaded.
              </p>
            </>
          )}
          {result && !example && modified && (
            <div className="revision-help">
              <p className="sensitive">
                Opening a new review clears your current decisions and private notes. They do not move
                to a new history.
              </p>
              <button
                className="link mt-2"
                onClick={async () => {
                  try {
                    await saveNotes(before, decisions)
                    setNoteSaved(true)
                  } catch {
                    setError('Unable to save the current notes.')
                  }
                }}
              >
                {noteSaved ? 'Download notes again' : 'Save current notes'}
              </button>
            </div>
          )}
          {error && (
            <div className="mt-4">
              <Notice>{error}</Notice>
            </div>
          )}
          <div className="modal-actions flex gap-3 flex-wrap items-center justify-between">
            <button className="btn" onClick={close}>
              {result ? (example ? 'Back to example' : 'Keep current review') : 'Cancel'}
            </button>
            {result ? (
              !example && (
                <button
                  className="btn primary"
                  onClick={() => {
                    if (result.files !== 'demo') open(result.files, result.report)
                  }}
                >
                  Open updated review <ArrowRight />
                </button>
              )
            ) : (
              <button className="btn primary" disabled={!example && !files.length} onClick={compare}>
                <ArrowsLeftRight />
                {example ? 'Compare example' : 'Compare history'}
              </button>
            )}
          </div>
        </>
      )}
    </Modal>
  )
}
