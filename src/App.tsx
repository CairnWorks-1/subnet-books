import { useEffect, useRef, useState } from 'react'
import { Footer, Header, Modal, Notice, Progress } from './ui/common'
import { Guide, Home } from './ui/Home'
import { ImportPanel } from './ui/Import'
import { ExportPanel } from './ui/Export'
import { Review } from './ui/Review'
import { RevisionPanel } from './ui/Revision'
import { runJob } from './jobs'
import { mimeXlsx, save } from './export/client'
import type { Report, Decisions } from './engine/model'
import type { WalletChoices } from './engine/scope'

type Screen = {
  report: Report
  original: File[] | 'demo'
  mapping: boolean
  start: number
  version: number
}
type Panel = 'import' | 'compare' | 'how' | 'privacy' | 'export' | 'confirm' | 'loading' | null

export default function App() {
  const [screen, setScreen] = useState<Screen | null>(null)
  const [panel, show] = useState<Panel>(null)
  const [files, setFiles] = useState<File[]>([])
  const [wallets, setWallets] = useState<WalletChoices | null>(null)
  const [error, setError] = useState('')
  const [decisions, setDecisions] = useState<Decisions>({})
  const busy = useRef<AbortController | null>(null)
  const [loading, setLoading] = useState(false)
  const modified = Object.keys(decisions).length > 0
  const close = () => {
    setError('')
    show(null)
    setFiles([])
    setWallets(null)
  }
  const stop = () => {
    busy.current?.abort()
    busy.current = null
    setLoading(false)
    if (panel === 'loading') close()
  }
  const choose = (add?: File[]) => {
    setFiles(add ?? (screen && screen.original !== 'demo' ? screen.original : []))
    setError('')
    show('import')
  }
  const home = () => {
    stop()
    close()
    setScreen(null)
    setDecisions({})
    if (location.search.includes('demo=1') && location.protocol !== 'file:')
      history.replaceState({}, '', location.pathname)
    window.scrollTo(0, 0)
  }
  async function run(
    original: File[] | 'demo',
    mapping = false,
    start = 0,
    askForWallet = false,
    trackerWallet?: string,
  ) {
    if (busy.current) return
    const controller = new AbortController()
    busy.current = controller
    setLoading(true)
    setError('')
    if (original === 'demo') show('loading')
    try {
      const result = await runJob(
        {
          kind: 'analyze',
          files: original,
          options: { mapNumberedAlpha: mapping, trackerWallet },
          askForWallet,
        },
        controller.signal,
      )
      if (controller.signal.aborted) return
      if (result.kind === 'wallets') {
        setWallets(result.choices)
        return
      }
      const { report } = result
      setScreen((prev) => ({ report, original, mapping, start, version: (prev?.version ?? 0) + 1 }))
      setDecisions({})
      close()
      window.scrollTo(0, 0)
    } catch (e) {
      if (!controller.signal.aborted) {
        setError(e instanceof Error ? e.message : 'This review could not finish.')
        if (original === 'demo') show(null)
      }
    } finally {
      if (busy.current === controller) {
        busy.current = null
        setLoading(false)
      }
    }
  }
  async function exportBook(redacted: boolean) {
    if (!screen || busy.current) return false
    const controller = new AbortController()
    busy.current = controller
    setLoading(true)
    setError('')
    const sample = screen.original === 'demo'
    try {
      const bytes = await runJob(
        { kind: 'workbook', report: screen.report, options: { decisions, redacted, sample } },
        controller.signal,
      )
      if (controller.signal.aborted) return false
      const name =
        'subnet-books-' + (sample ? 'example-' : '') + (redacted ? 'redacted' : 'full') + '.xlsx'
      save(name, bytes, mimeXlsx)
      return true
    } catch (e) {
      if (!controller.signal.aborted)
        setError(e instanceof Error ? e.message : 'Could not build workbook.')
      return false
    } finally {
      if (busy.current === controller) {
        busy.current = null
        setLoading(false)
      }
    }
  }
  useEffect(() => {
    if (new URLSearchParams(location.search).get('demo') === '1') void run('demo')
    const avoidNav = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes('Files')) e.preventDefault()
    }
    window.addEventListener('dragover', avoidNav)
    window.addEventListener('drop', avoidNav)
    return () => {
      busy.current?.abort()
      busy.current = null
      window.removeEventListener('dragover', avoidNav)
      window.removeEventListener('drop', avoidNav)
    }
  }, [])
  useEffect(() => {
    if (!modified) return
    const unload = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = true
    }
    window.addEventListener('beforeunload', unload)
    return () => window.removeEventListener('beforeunload', unload)
  }, [modified])
  return (
    <>
      <a href="#main" className="skip">
        Skip to content
      </a>
      <Header
        review={!!screen}
        onHome={() => (modified ? show('confirm') : home())}
        onGuide={() => show('how')}
      />
      {!panel && error && (
        <div className="wrap mt-5">
          <Notice onDismiss={() => setError('')}>{error}</Notice>
        </div>
      )}
      {screen ? (
        <Review
          key={screen.version}
          report={screen.report}
          demo={screen.original === 'demo'}
          mapping={screen.mapping}
          startIndex={screen.start}
          changeFiles={() => choose()}
          changeWallet={() => {
            if (screen.original === 'demo') return
            choose()
            void run(screen.original, screen.mapping, 0, true)
          }}
          compareUpdate={() => show('compare')}
          openExport={() => show('export')}
          decisions={decisions}
          updateDecisions={setDecisions}
        />
      ) : (
        <Home
          choose={() => choose([])}
          demo={(idx) => void run('demo', false, idx)}
          onDrop={choose}
          onGuide={() => show('how')}
        />
      )}
      <Footer onPrivacy={() => show('privacy')} />
      {panel === 'import' && (
        <ImportPanel
          initial={files}
          initialMapping={screen?.mapping ?? false}
          busy={loading}
          error={error}
          modified={modified}
          dismiss={close}
          wallets={wallets}
          initialFilter={!!screen?.report.scope}
          backToFiles={() => {
            setWallets(null)
            setError('')
          }}
          submit={(items, map, filter, label) => run(items, map, 0, filter, label)}
          cancel={stop}
          clearError={() => setError('')}
        />
      )}
      {panel === 'loading' && (
        <Modal title="Opening example" onClose={stop}>
          <Progress cancel={stop} />
        </Modal>
      )}
      {panel === 'compare' && screen && (
        <RevisionPanel
          original={screen.original}
          before={screen.report}
          decisions={decisions}
          close={close}
          open={(original, report) => {
            setScreen({ ...screen, original, report, start: 0, version: screen.version + 1 })
            setDecisions({})
            close()
            window.scrollTo(0, 0)
          }}
        />
      )}
      {panel === 'export' && screen && (
        <ExportPanel
          report={screen.report}
          decisions={decisions}
          isSample={screen.original === 'demo'}
          onClose={close}
          busy={loading}
          cancel={stop}
          onExport={exportBook}
          error={error}
        />
      )}
      {(panel === 'how' || panel === 'privacy') && (
        <Guide privacy={panel === 'privacy'} close={close} />
      )}
      {panel === 'confirm' && (
        <Modal title="Clear this review?" onClose={close}>
          <p className="description">
            This removes the files, notes and decisions from this tab. Your original files and previous
            downloads stay on your device.
          </p>
          <div className="modal-actions flex gap-3 justify-end flex-wrap">
            <button className="btn" onClick={close}>
              Keep review
            </button>
            <button className="btn primary" onClick={home}>
              Clear and start over
            </button>
          </div>
        </Modal>
      )}
    </>
  )
}
