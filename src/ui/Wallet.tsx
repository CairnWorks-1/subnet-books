import { useMemo, useState } from 'react'
import { ArrowLeft, ArrowRight, Info } from '@phosphor-icons/react'
import type { WalletChoices } from '../engine/scope'
import type { WalletScope } from '../engine/model'
import { Modal, Notice, plural, Progress } from './common'

// Keep controls, direction marks and hidden label differences visible while
// returning the original label verbatim to the local worker.
export const walletText = (text: string) =>
  text.replace(
    /[\p{Cf}\p{Cc}\p{Zl}\p{Zp}]/gu,
    (c) => '\\u{' + c.codePointAt(0)!.toString(16).toUpperCase() + '}',
  )

export function SelectWallet({
  choices,
  confirm,
  dismiss,
  cancel,
  busy,
  back,
  error,
  modified,
}: {
  choices: WalletChoices
  confirm: (label: string) => void
  dismiss: () => void
  cancel: () => void
  busy: boolean
  back: () => void
  error: string
  modified: boolean
}) {
  const [selected, setSelected] = useState<number | null>(null)
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(0)
  const size = 20
  const results = useMemo(() => {
    const q = search.toLowerCase().trim()
    const hits: number[] = []
    for (const [i, w] of choices.wallets.entries())
      if (!q || w.label.toLowerCase().includes(q)) hits.push(i)
    return hits
  }, [choices, search])
  const active = selected === null ? null : choices.wallets[selected]
  return (
    <Modal
      title="Choose a CoinTracker wallet"
      sub="Match the accounts"
      onClose={dismiss}
      locked={busy}
      wide
    >
      {busy ? (
        <Progress cancel={cancel} />
      ) : (
        <>
          <p className="description">
            Choose the label that belongs to this Taostats coldkey. If two accounts share a label, use a
            single-wallet export instead.
          </p>
          <div className="wallet-id mt-4 mb-5">
            <span className="meta">
              Taostats · <bdi>{walletText(choices.network)}</bdi>
            </span>
            <code className="mono wrap-any block mt-1">
              <bdi>{walletText(choices.coldkey)}</bdi>
            </code>
          </div>
          <fieldset className="wallet-set">
            <legend className="strong-label mb-2">
              CoinTracker · {plural(choices.wallets.length, 'label')}
            </legend>
            {choices.wallets.length > 8 && (
              <input
                type="search"
                className="control mb-2 w-full"
                autoComplete="off"
                spellCheck={false}
                aria-label="Filter wallet labels"
                placeholder="Filter wallet labels"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value)
                  setPage(0)
                  setSelected(null)
                }}
              />
            )}
            {!results.length && (
              <p role="status" className="meta">
                No matching labels. Try another filter.
              </p>
            )}
            {results.length > 0 && (
              <div className="wallet-list">
                {results.slice(size * page, size * (page + 1)).map((i) => {
                  const w = choices.wallets[i]
                  return (
                    <label key={i} className={i === selected ? 'chosen' : ''}>
                      <input
                        type="radio"
                        name="review-wallet"
                        checked={selected === i}
                        onChange={() => setSelected(i)}
                      />
                      <bdi className="wallet-label">{walletText(w.label)}</bdi>
                      <span className="meta">{plural(w.count, 'row')}</span>
                    </label>
                  )
                })}
              </div>
            )}
            {results.length > size && (
              <div className="flex mt-2 justify-between">
                <button
                  className="link"
                  disabled={!page}
                  onClick={() => {
                    setPage(page - 1)
                    setSelected(null)
                  }}
                >
                  Previous
                </button>
                <span className="meta" aria-live="polite">
                  {page + 1} of {Math.ceil(results.length / size)}
                </span>
                <button
                  className="link"
                  disabled={(page + 1) * size >= results.length}
                  onClick={() => {
                    setPage(page + 1)
                    setSelected(null)
                  }}
                >
                  Next
                </button>
              </div>
            )}
          </fieldset>
          <p className="meta mt-3">
            The review omits other wallets and unlabeled rows. Transfers between labels show only the
            selected side for manual review. Counts can overlap when a transfer involves two wallets.
          </p>
          {modified && (
            <p className="sensitive mt-3">
              Starting a new review replaces any unsaved notes and decisions.
            </p>
          )}
          {error && (
            <div className="mt-3">
              <Notice>{error}</Notice>
            </div>
          )}
          <div className="modal-actions flex justify-between items-center gap-3 flex-wrap">
            <button className="link" onClick={back}>
              <ArrowLeft /> Change files
            </button>
            <button
              className="btn primary"
              disabled={!active}
              onClick={() => active && confirm(active.label)}
            >
              Review wallet <ArrowRight />
            </button>
          </div>
        </>
      )}
    </Modal>
  )
}

export function ScopeNotice({ scope, onChange }: { scope: WalletScope; onChange: () => void }) {
  const selected = scope.sources.reduce((total, file) => total + file.selected, 0)
  const outside = scope.sources.reduce((total, file) => total + file.outside, 0)
  const unassigned = scope.sources.reduce((total, file) => total + file.unassigned, 0)
  const partial = scope.sources.reduce((total, file) => total + file.partial, 0)
  return (
    <div className="quiet-notice scope-notice">
      <Info />
      <div className="min-w-0 grow">
        <strong>
          CoinTracker · <bdi className="wallet-label">{walletText(scope.label)}</bdi>
        </strong>
        <p>
          {plural(selected, 'row')} in scope · {outside.toLocaleString('en-US')} outside ·{' '}
          {unassigned.toLocaleString('en-US')} unassigned
          {partial > 0 ? ' · ' + partial.toLocaleString('en-US') + ' partial' : ''}
        </p>
        <details className="mt-1">
          <summary>How the wallet filter works</summary>
          <p className="mt-1">
            You paired this label with <bdi>{walletText(scope.coldkey)}</bdi> on{' '}
            <bdi>{walletText(scope.network)}</bdi>. Verify both exports cover the same account and UTC
            dates.
          </p>
          <p className="mt-1">
            Partial rows show only your side of a transfer or a record with an unclear fee payer. They
            count toward selected rows and stay out of automatic comparisons. Unassigned rows have
            missing labels or misaligned columns.
          </p>
        </details>
      </div>
      <button className="link shrink-0" onClick={onChange}>
        Change wallet
      </button>
    </div>
  )
}
