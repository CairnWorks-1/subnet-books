import LocalWorker from './engine/worker?worker&inline'
import type { Job, UpdateResult } from './engine/worker'
import { readBrowserFiles, type BrowserReview, type CsvBytes } from './engine/run'

async function sendJob(worker: Worker, job: Job, signal: AbortSignal) {
  if (job.kind !== 'workbook' && job.files !== 'demo') {
    const files = await readBrowserFiles(job.files, signal)
    if (signal.aborted) return
    const message: Job<CsvBytes> = { ...job, files }
    worker.postMessage(
      message,
      files.map((file) => file.buffer),
    )
  } else {
    worker.postMessage(job)
  }
}

export function runJob<T extends Job>(job: T, signal: AbortSignal) {
  return new Promise<
    T['kind'] extends 'analyze'
      ? BrowserReview
      : T['kind'] extends 'compare'
        ? UpdateResult
        : Uint8Array
  >((resolve, reject) => {
    const worker = new LocalWorker()
    function cleanup() {
      worker.terminate()
      signal.removeEventListener('abort', cancel)
    }
    function cancel() {
      cleanup()
      reject(new DOMException('Cancelled', 'AbortError'))
    }
    if (signal.aborted) {
      cancel()
      return
    }
    signal.addEventListener('abort', cancel, { once: true })
    worker.onmessage = ({ data }) => {
      cleanup()
      if (!data.ok) reject(new Error(data.message))
      else resolve(data.report ?? data.bytes)
    }
    worker.onerror = () => {
      cleanup()
      reject(
        new Error('Local processing stopped. Try a smaller set of files in an up-to-date browser.'),
      )
    }
    void sendJob(worker, job, signal).catch((error) => {
      if (signal.aborted) return
      cleanup()
      reject(error)
    })
  })
}
