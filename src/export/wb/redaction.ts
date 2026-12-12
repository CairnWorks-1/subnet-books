import type { Origin, Source } from '../../engine/model'

// Keep reference keys useful across sheets without copying unexpected raw IDs.
// Aliases last for a single export. Equal values in different fields (e.g. two
// kinds of transaction ID) belong to separate namespaces.
export function disclosure(redacted: boolean) {
  const alias = (prefix: string, allowed?: RegExp) => {
    const map = new Map<string, string>()
    return (value: string) => {
      if (!redacted || !value || allowed?.test(value)) return value
      if (!map.has(value)) map.set(value, prefix + ' ' + (map.size + 1))
      return map.get(value)!
    }
  }
  const keep = (value: string, allowed?: RegExp) =>
    !redacted || !value || allowed?.test(value) ? value : '[withheld]'
  const fileLabel = alias('File')

  return {
    file: alias('Source', /^f\d+$/),
    filename: (source: Source) => (redacted ? fileLabel(source.id) : source.name),
    row: alias('Row', /^f\d+:\d+$/),
    finding: alias('Finding', /^R[0-9]+$/),
    wallet: alias('Wallet'),
    network: alias('Network'),
    extrinsic: alias('Extrinsic'),
    tx: alias('Transaction'),
    txHash: alias('Hash'),
    block: alias('Block'),
    asset: alias('Asset', /^(?:TAO|(?:SN|ALPHA)\d{1,6}|BTC|ETH|USDC|USDT|USD|AUD|EUR|GBP)$/),
    action: alias(
      'Action',
      /^(?:opening_balance|closing_balance|balance|transfer|transfer_in|transfer_out|fee|network_fee|transaction_fee|gas_fee|stake|unstake|token_swap|swap|income|burned_register|subnet_registration_cost|send|receive|sent|received|trade|buy|sell|deposit|withdrawal|reward|staking|staking_reward|payment|gift|airdrop|lost|donation|mining|interest|expense|mint|burn|ignored|spam|other|unknown)$/i,
    ),
    amount: (value: string) => keep(value, /^-?(?:\d+(?:\.\d*)?|\.\d+)$/),
    time: (value: string) => keep(value, /^\d{4}-\d\d-\d\d(?:T\d\d:\d\d(?::\d\d(?:\.\d+)?)?Z)?$/),
    note: (value: string) => keep(value),
    origin: (value: Origin) => (value === 'taostats' ? 'Taostats' : 'CoinTracker'),
  }
}
