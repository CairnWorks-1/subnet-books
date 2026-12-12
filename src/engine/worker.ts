import { analyze, startReview, type CsvBytes } from './run'
import { compareRevision, type Revision } from './revision'
import { WalletScopeError } from './scope'
import { sample, correctedExample } from '../data/sample'
import { workbook } from '../export/workbook'
import type { Report, ExportOptions } from './model'
import type { MatchOptions } from './reconcile'

export interface UpdateResult {
  report: Report
  revision: Revision
}

export type Job<F extends File | CsvBytes = File> =
  | { kind: 'compare'; before: Report; files: F[] | 'demo' }
  | { kind: 'analyze'; files: F[] | 'demo'; options: MatchOptions; askForWallet?: boolean }
  | { kind: 'workbook'; report: Report; options: ExportOptions }

self.onmessage = async ({ data }: MessageEvent<Job<CsvBytes>>) => {
  try {
    if (data.kind === 'analyze') {
      const report = await startReview(
        data.files === 'demo' ? sample : data.files,
        data.options,
        data.askForWallet,
      )
      self.postMessage({ ok: true, report })
    } else if (data.kind === 'compare') {
      const report = await analyze(data.files === 'demo' ? correctedExample() : data.files, {
        trackerWallet: data.before.scope?.label,
        mapNumberedAlpha: data.before.mapNumberedAlpha,
      })
      const revision = compareRevision(data.before, report)
      self.postMessage({ ok: true, report: { report, revision } satisfies UpdateResult })
    } else {
      const bytes = workbook(data.report, data.options)
      self.postMessage({ ok: true, bytes }, { transfer: [bytes.buffer] })
    }
  } catch (error) {
    self.postMessage({
      ok: false,
      message:
        data.kind === 'compare' && data.before.scope && error instanceof WalletScopeError
          ? 'Choose only replacement CoinTracker histories that include the selected wallet. The original Taostats files are already included.'
          : error instanceof Error
            ? error.message
            : 'The review failed. Please check the file formats and try again.',
    })
  }
}
