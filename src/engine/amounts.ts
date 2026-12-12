import Big from 'big.js'

/** Monetary values stay decimal strings during parsing, comparison and export. */
export const quantity = (v: string): string => (v === '' ? '' : new Big(v).toFixed())
export const add = (a: string, b: string): string =>
  b === '' ? a : new Big(a || '0').plus(b).toFixed()
export const positive = (v: string): boolean => v !== '' && new Big(v).gt(0)
export const hasMovement = (r: { credit: string; debit: string }) =>
  positive(r.credit) || positive(r.debit)
export const registration = (event: string) =>
  event === 'burned_register' || event === 'subnet_registration_cost'
export const priceMissing = (r: {
  action: string
  income: string
  incomeUsd: string
  priceUsd: string
  debit: string
  credit: string
}) =>
  r.action === 'income' ? positive(r.income) && !r.incomeUsd : hasMovement(r) && !positive(r.priceUsd)
export const compactToken = (asset: string) =>
  /^(?:TAO|SN\d{1,6}|ALPHA\d{1,6})$/.test(asset) ? asset : 'units'

export function display(value: string, grouped = true): string {
  if (!value) return '—'
  const [whole, fraction] = quantity(value).split('.')
  return (
    (grouped ? whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',') : whole) + (fraction ? '.' + fraction : '')
  )
}

export function money(value: string): string {
  if (value === '') return '—'
  const [whole, fraction] = new Big(value).toFixed(2).split('.')
  return '$' + whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + '.' + fraction
}
