import LocalWorker from './engine/worker?worker&inline'
import type { Job } from './engine/worker'
import type { Report } from './engine/model'

export function runJob<T extends Job>(job: T, signal: AbortSignal) {
  return new Promise<T['kind'] extends 'analyze' ? Report : Uint8Array>((resolve, reject) => {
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
    try {
      worker.postMessage(job)
    } catch (error) {
      cleanup()
      reject(error)
    }
  })
}
