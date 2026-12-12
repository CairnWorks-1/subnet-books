import { useState } from 'react'
import {
  DownloadSimple,
  ArrowUpRight,
  FileXls,
  ShieldCheck,
  Heart,
  CheckCircle,
  FileText,
} from '@phosphor-icons/react'
import { External, Modal, Notice, plural, Progress } from './common'
import type { Report, Decisions } from '../engine/model'
import { supportURL } from '../config'
import { saveNotes } from '../export/client'

export function ExportPanel({
  report,
  decisions,
  isSample,
  onClose,
  busy,
  cancel,
  onExport,
  error,
}: {
  report: Report
  decisions: Decisions
  isSample: boolean
  onClose: () => void
  busy: boolean
  cancel: () => void
  onExport: (redacted: boolean) => Promise<boolean>
  error: string
}) {
  const [redacted, setRedacted] = useState(true)
  const [saved, setSaved] = useState(false)
  const [issue, setIssue] = useState('')
  const excluded = report.rows.filter((r) => r.excluded).length
  const n = Object.values(decisions).filter((d) => d.note).length
  return (
    <Modal title={saved ? 'Workbook prepared' : 'Export review'} onClose={onClose} locked={busy}>
      {busy ? (
        <Progress cancel={cancel} workbook />
      ) : saved ? (
        <>
          <div className="success-strip">
            <CheckCircle size={23} weight="fill" />
            <div>
              <strong>Excel download started</strong>
              <p>
                Find the {redacted ? 'redacted' : 'full'} workbook in your downloads. Check the Summary
                tab for exclusions and limits.
              </p>
            </div>
          </div>
          <h3 className="mt-6">Was this useful?</h3>
          <p className="description mt-2">
            Subnet Books is free and open source. If the check saved you time, you can support
            improvements with USDC on Base. This is optional.
          </p>
          <div className="mt-5 flex flex-wrap items-center gap-3">
            <External href={supportURL()} className="btn primary">
              <Heart />
              Support the project <ArrowUpRight />
            </External>
            <button className="btn" onClick={onClose}>
              Back to review
            </button>
          </div>
          <button className="link mt-5" onClick={() => setSaved(false)}>
            Export another copy
          </button>
        </>
      ) : (
        <>
          <div className="file-summary flex gap-3 items-center mb-5">
            <FileXls size={32} weight="duotone" className="shrink-0" />
            <div>
              <strong>{isSample ? 'Example workbook' : 'Review workbook'} · .xlsx</strong>
              <p>
                {plural(report.rows.length, 'row')} · {plural(report.findings.length, 'finding')} · 9
                sheets
              </p>
            </div>
          </div>
          <p className="description">
            Includes source line references, findings, decisions, totals and candidate links. Every
            sheet is generated locally.
          </p>
          {report.scope && (
            <p className="meta mt-3">
              This review includes the chosen CoinTracker label only. Both workbook versions use aliases
              for filenames. Original file hashes in the full copy cover all input bytes, including
              omitted rows.
            </p>
          )}
          {excluded > 0 && (
            <p className="sensitive mt-3">
              {plural(excluded, 'row')} excluded from totals and links. These rows remain in the
              workbook.
            </p>
          )}
          <label className="redact-option flex items-start gap-3">
            <input type="checkbox" checked={redacted} onChange={(e) => setRedacted(e.target.checked)} />
            <span>
              <strong>Redact identifying fields</strong>
              <span className="block meta mt-1.5">
                Replace wallet and transaction identifiers, filenames and file hashes. Omit private
                notes. Amounts, dates and asset labels remain visible.
              </span>
            </span>
          </label>
          {!redacted && (
            <div className="sensitive">
              The full workbook can include names, public wallet IDs and your notes. Keep it private.
            </div>
          )}
          {redacted && n > 0 && (
            <p className="meta">
              {plural(n, 'note')} omitted. Choose a full export or save your notes separately.
            </p>
          )}
          {(error || issue) && <Notice>{error || issue}</Notice>}
          <div className="modal-actions grid gap-3">
            <button
              className="btn primary"
              onClick={async () => {
                if (await onExport(redacted)) setSaved(true)
              }}
            >
              <DownloadSimple />
              Download {redacted ? 'redacted' : 'full'} workbook
            </button>
            <button
              className="btn"
              onClick={() =>
                saveNotes(report, decisions).catch(() =>
                  setIssue('Unable to save notes in this browser.'),
                )
              }
            >
              <FileText />
              Save private notes file
            </button>
          </div>
          <p className="meta inline-flex gap-2 mt-4 items-center">
            <ShieldCheck size={22} className="shrink-0" />
            Notes files hold your decisions, notes and a file fingerprint. Reload the same CSVs in order
            with the same wallet selection and matching options to restore them.
          </p>
        </>
      )}
    </Modal>
  )
}
