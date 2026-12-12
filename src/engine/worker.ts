import { analyze } from './run'
import { sample } from '../data/sample'
import { workbook } from '../export/workbook'
import type { Report, ExportOptions } from './model'
import type { MatchOptions } from './reconcile'

export type Job =
  | { kind: 'analyze'; files: File[] | 'demo'; options: MatchOptions }
  | { kind: 'workbook'; report: Report; options: ExportOptions }

self.onmessage = async ({ data }: MessageEvent<Job>) => {
  try {
    if (data.kind === 'analyze') {
      const report = await analyze(data.files === 'demo' ? sample : data.files, data.options)
      self.postMessage({ ok: true, report })
    } else {
      const bytes = workbook(data.report, data.options)
      self.postMessage({ ok: true, bytes }, { transfer: [bytes.buffer] })
    }
  } catch (error) {
    self.postMessage({
      ok: false,
      message:
        error instanceof Error
          ? error.message
          : 'The review failed. Please check the file formats and try again.',
    })
  }
}
