import { FileCsv, FileArrowUp, Plus, X, ArrowRight, LockKey } from '@phosphor-icons/react'
import { useRef, useState } from 'react'
import { Modal, Notice, plural, Progress } from './common'
import { maxBytes, maxFiles } from '../engine/run'
import type { WalletChoices } from '../engine/scope'
import { SelectWallet } from './Wallet'

export function ImportPanel({
  initial,
  initialMapping,
  wallets,
  backToFiles,
  initialFilter,
  modified,
  busy,
  error,
  dismiss,
  submit,
  cancel,
  clearError,
}: {
  initial: File[]
  initialMapping: boolean
  modified: boolean
  busy: boolean
  error: string
  dismiss: () => void
  submit: (files: File[], map: boolean, filter: boolean, label?: string) => void
  wallets: WalletChoices | null
  backToFiles: () => void
  initialFilter: boolean
  cancel: () => void
  clearError: () => void
}) {
  const [files, setFiles] = useState<File[]>(initial)
  const [map, setMap] = useState(initialMapping)
  const [filter, setFilter] = useState(initialFilter)
  const [over, setOver] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)
  const add = (newFiles: FileList | null) => {
    if (!newFiles?.length) return
    const next = Array.from(newFiles)
    clearError()
    setFiles((prev) => prev.concat(next))
  }
  const bytes = files.reduce((acc, f) => acc + f.size, 0)
  const problem =
    files.length > maxFiles
      ? 'Choose up to 256 files.'
      : bytes > maxBytes
        ? 'Your selection exceeds 36 MiB. Choose a smaller date range or split by wallet.'
        : files.some((file) => !/\.csv$/i.test(file.name))
          ? 'Use .csv files only. Extract any archives before adding the files.'
          : files.some((file) => !file.size)
            ? 'Remove empty files and check the original downloads.'
            : error
  if (wallets)
    return (
      <SelectWallet
        choices={wallets}
        busy={busy}
        error={error}
        back={backToFiles}
        dismiss={dismiss}
        cancel={cancel}
        confirm={(label) => submit(files, map, true, label)}
        modified={modified}
      />
    )
  return (
    <Modal title="Choose your reports" sub="New review" onClose={dismiss} locked={busy} wide>
      {busy ? (
        <Progress cancel={cancel} />
      ) : (
        <>
          <p className="description mb-4">
            Choose the TAO and subnet CSVs from Taostats. You can add CoinTracker transaction history
            for the same wallet and dates.
          </p>
          <input
            aria-label="Select CSV files"
            ref={fileInput}
            onChange={(e) => {
              add(e.target.files)
              e.target.value = ''
            }}
            type="file"
            accept=".csv,text/csv"
            multiple
            hidden
          />
          <button
            className={'picker w-full ' + (over ? 'over' : '')}
            onClick={() => fileInput.current?.click()}
            onDragOver={(e) => {
              e.preventDefault()
              setOver(true)
            }}
            onDragLeave={() => setOver(false)}
            onDrop={(e) => {
              e.preventDefault()
              setOver(false)
              add(e.dataTransfer.files)
            }}
          >
            {files.length ? <Plus size={21} /> : <FileArrowUp size={23} />}{' '}
            <strong>{files.length ? 'Add more CSV files' : 'Browse files or drop them here'}</strong>
            <span>UTF-8 CSV · Up to 36 MiB total</span>
          </button>
          {files.length > 0 && (
            <>
              <div className="mt-4 mb-2 flex justify-between items-center">
                <span className="meta">
                  {plural(files.length, 'file')} · {size(bytes)}
                </span>
                <button
                  className="link"
                  onClick={() => {
                    setFiles([])
                    clearError()
                  }}
                >
                  Clear all
                </button>
              </div>
              <ol className="file-list">
                {files.map((f, i) => (
                  <li key={i} className="flex gap-2 items-center">
                    <span className="subtle mono">{i + 1}</span>
                    <FileCsv className="shrink-0" size={19} />
                    <span className="truncate min-w-0 flex-1" title={f.name}>
                      {f.name}
                    </span>
                    <span className="meta shrink-0">{size(f.size)}</span>
                    <button
                      aria-label={'Remove ' + f.name}
                      onClick={() => {
                        clearError()
                        setFiles(files.filter((_, index) => index !== i))
                      }}
                      className="icon-button shrink-0"
                    >
                      <X size={14} />
                    </button>
                  </li>
                ))}
              </ol>
            </>
          )}
          <details className="options mt-4">
            <summary>
              Matching options {filter ? '· wallet filter on' : ''} {map ? '· numbered ALPHA on' : ''}
            </summary>
            <label className="flex gap-2.5 mt-3">
              <input type="checkbox" checked={filter} onChange={(e) => setFilter(e.target.checked)} />
              <span>
                Choose one CoinTracker wallet
                <small className="block meta mt-1">
                  Omit rows with different or missing wallet labels. If several labels are present for
                  one Taostats coldkey, we’ll ask automatically.
                </small>
              </span>
            </label>
            <label className="flex gap-2.5 mt-3">
              <input type="checkbox" checked={map} onChange={(e) => setMap(e.target.checked)} />
              <span>
                Match numbered ALPHA symbols to subnet numbers
                <small className="block meta mt-1">
                  Only enable this if you verified that ALPHA8 means SN8, for example. ALPHA0 always
                  stays separate.
                </small>
              </span>
            </label>
          </details>
          {problem && (
            <div className="mt-4">
              <Notice>{problem}</Notice>
            </div>
          )}
          {modified && (
            <p className="sensitive mt-3">
              Running the check replaces current decisions and notes. Save your notes first if you need
              them.
            </p>
          )}
          <div className="modal-actions flex justify-between gap-4 items-center flex-wrap">
            <span className="meta inline-flex gap-1.5 items-center">
              <LockKey size={16} />
              Processed locally
            </span>
            <button
              className="btn primary"
              onClick={() => submit(files, map, filter)}
              disabled={!files.length || !!(problem && problem !== error)}
            >
              Review files <ArrowRight />
            </button>
          </div>
        </>
      )}
    </Modal>
  )
}

function size(bytes: number) {
  return bytes >= 1024 * 1024
    ? (bytes / (1024 * 1024)).toFixed(1) + ' MiB'
    : Math.max(1, Math.round(bytes / 1024)) + ' KiB'
}
