export const studio = 'Cairn Works'
export const sourceURL = 'https://github.com/CairnWorks-1/subnet-books'
export const site = 'https://subnet-books.cairnworks.here.now'
export const contact = 'cairnworks-projects-ec178e@5c353e.inboxapi.ai'
export const guides = {
  tao: 'https://taostats.io/blog/how-to-export-tao-tax-report',
  schema: 'https://taostats.io/docs/api-reference/tax/get-tax-report',
  tracker:
    'https://support.cointracker.com/hc/en-us/articles/10817672153617-Export-your-transaction-history-from-CoinTracker',
  burns:
    'https://feedback.cointracker.com/product-feedback/p/tao-registration-burn-missing-for-bittensor-subnet-registrations',
  alpha:
    'https://feedback.cointracker.com/product-feedback/p/improved-support-for-pricing-with-alpha-tokens-on-bittensor-tao-blockchain',
}
export const isOffline = () => location.protocol === 'file:'
export const supportURL = () => (isOffline() ? site : '') + '/support.html'
export const businessURL = () => (isOffline() ? site : '') + '/studio.html'
