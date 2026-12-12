# Sources for the registration check

Checked on 13 December 2026 AEDT.

- On 4 December 2026 CoinTracker acknowledged a report of a Bittensor wallet import showing a network fee while omitting the registration debit. The post describes reported behaviour. Each wallet export needs its own comparison. [CoinTracker issue report](https://feedback.cointracker.com/product-feedback/p/tao-registration-burn-missing-for-bittensor-subnet-registrations)
- CoinTracker documents wallet and date filters on the Transactions page. Its CSV download uses the selected filters. [Export your transaction history from CoinTracker](https://support.cointracker.com/hc/en-us/articles/10817672153617-Export-your-transaction-history-from-CoinTracker)
- Taostats explains that each file covers one wallet and token, gives the UTC convention and describes historical pricing. It distinguishes the cost of a miner’s slot from the cost of creating a subnet. [Taostats export guide](https://taostats.io/blog/how-to-export-tao-tax-report)
- The Taostats reporting guide lists `burned_register`, `fee` and `subnet_registration_cost`. The registration call reference confirms that `burned_register` registers a hotkey on a subnet. The English reporting page was indexed but refused a direct fetch. Its French-locale page served the same English field list. [Taostats reporting guide](https://taostats.io/docs/understanding-taostats/taostats-pro/bittensor-tax-reporting) · [French-locale copy](https://taostats.io/fr/docs/understanding-taostats/taostats-pro/bittensor-tax-reporting) · [Registration calls](https://taostats.io/docs/understanding-taostats/extrinsics/list-of-all-extrinsics#registration)
- The report schema defines the debit amount, coldkey, network, timestamp, block, extrinsic ID and nullable USD price. [Taostats report fields](https://taostats.io/docs/api-reference/tax/get-tax-report)

## Fictional records

Count the CSV header as line 1. In `demo-taostats-TAO.csv`, lines 4 and 5 give debits of 0.72 TAO and 0.0001 TAO under extrinsic `9473826-0003`. Both have a fictional price of 149.61 USD per TAO. In `demo-cointracker-transactions.csv`, line 3 has ID `DEMO-002`, a 0.0001 TAO fee, an empty sent quantity and an empty transaction hash. No row in that file supplies the corresponding 0.72 TAO debit. The dates, identifiers, prices and amounts come from the [Subnet Books demo fixture](../src/data/sample.ts).
