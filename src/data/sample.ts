import type { Input } from '../engine/model'

// Original fictional entries in UTC. Identifiers, quantities and prices are invented.
// Field references for these fixtures
// https://taostats.io/docs/api-reference/tax/get-tax-report
// https://github.com/adamdecaf/bittensor-taxes/tree/master/examples
// https://github.com/mayanhavoc/cointracker-2-books#step-6-prepare-test-csv
// The Nov 13 balances close the complete days. The Nov 14 swap lacks an SN41 credit.
// The tracker also lacks the registration debit and has an unresolved ALPHA0 entry.
// The SN19 swap credit is missing its USD quote.
export const sample: Input[] = [
  {
    name: 'demo-taostats-TAO.csv',
    text: `Coldkey,Block number,Timestamp,Network,Token,Transaction type,Debit amount,Credit amount,Extrinsic ID,Additional data,Total balance,Free balance,Staked balance,Locked balance,Reserved balance,Token price in USD,Token price in TAO,Daily income,Daily income USD,Date
DEMO-OPERATOR-01,9470010,2026-11-09T00:00:00.000Z,finney,TAO,,,,,,1.841206203,1.841206203,0,0,0,149.61,1,,,2026-11-09
DEMO-OPERATOR-01,9472228,2026-11-09T07:23:36.000Z,finney,TAO,transfer_in,,8.32851627,9472228-0004,DEMO-EXTERNAL,,,,,,149.61,1,,,
DEMO-OPERATOR-01,9473826,2026-11-09T12:43:12.000Z,finney,TAO,burned_register,0.72,,9473826-0003,SN19,,,,,,149.61,1,,,
DEMO-OPERATOR-01,9473826,2026-11-09T12:43:12.000Z,finney,TAO,fee,0.0001,,9473826-0003,registration_fee,,,,,,149.61,1,,,
DEMO-OPERATOR-01,9479673,2026-11-10T08:12:36.000Z,finney,TAO,token_swap,1.163726655,,9479673-0008,SN8,,,,,,152.17,1,,,
DEMO-OPERATOR-01,9479673,2026-11-10T08:12:36.000Z,finney,TAO,fee,0.0001098,,9479673-0008,staking_fee,,,,,,152.17,1,,,
DEMO-OPERATOR-01,9487567,2026-11-11T10:31:24.000Z,finney,TAO,token_swap,1.027554479,,9487567-0012,SN19,,,,,,150.43,1,,,
DEMO-OPERATOR-01,9487567,2026-11-11T10:31:24.000Z,finney,TAO,fee,0.00011024,,9487567-0012,staking_fee,,,,,,150.43,1,,,
DEMO-OPERATOR-01,9496666,2026-11-12T16:51:12.000Z,finney,TAO,token_swap,1.285555614,,9496666-0006,SN41,,,,,,153.84,1,,,
DEMO-OPERATOR-01,9496666,2026-11-12T16:51:12.000Z,finney,TAO,fee,0.00011104,,9496666-0006,staking_fee,,,,,,153.84,1,,,
DEMO-OPERATOR-01,9500709,2026-11-13T06:19:48.000Z,finney,TAO,token_swap,1.574300787,,9500709-0009,SN64,,,,,,151.36,1,,,
DEMO-OPERATOR-01,9500709,2026-11-13T06:19:48.000Z,finney,TAO,fee,0.00011301,,9500709-0009,staking_fee,,,,,,151.36,1,,,
DEMO-OPERATOR-01,9504357,2026-11-13T18:29:24.000Z,finney,TAO,transfer_out,1.712905728,,9504357-0001,DEMO-EXTERNAL,,,,,,151.36,1,,,
DEMO-OPERATOR-01,9504357,2026-11-13T18:29:24.000Z,finney,TAO,fee,0.00010568,,9504357-0001,transfer_fee,,,,,,151.36,1,,,
DEMO-OPERATOR-01,9506009,2026-11-13T23:59:48.000Z,finney,TAO,,,,,,2.68502944,2.68502944,0,0,0,151.36,1,,,2026-11-13
DEMO-OPERATOR-01,9509146,2026-11-14T10:27:12.000Z,finney,TAO,token_swap,0.413676532,,9509146-0005,SN41,,,,,,148.79,1,,,
DEMO-OPERATOR-01,9509146,2026-11-14T10:27:12.000Z,finney,TAO,fee,0.00011593,,9509146-0005,staking_fee,,,,,,148.79,1,,,
`,
  },
  {
    name: 'demo-taostats-SN8.csv',
    text: `Coldkey,Block number,Timestamp,Network,Token,Transaction type,Debit amount,Credit amount,Extrinsic ID,Additional data,Total balance,Free balance,Staked balance,Locked balance,Reserved balance,Token price in USD,Token price in TAO,Daily income,Daily income USD,Date
DEMO-OPERATOR-01,9470010,2026-11-09T00:00:00.000Z,finney,SN8,,,,,,0,,0,,,7.2875031,0.04871,,,2026-11-09
DEMO-OPERATOR-01,9479673,2026-11-10T08:12:36.000Z,finney,SN8,token_swap,,23.7835,9479673-0008,TAO,,,,,,7.4456781,0.04893,,,
DEMO-OPERATOR-01,9484409,2026-11-10T23:59:48.000Z,finney,SN8,,,,,,,,,,,7.4335045,0.04885,0.028149,0.21,2026-11-10
DEMO-OPERATOR-01,9491609,2026-11-11T23:59:48.000Z,finney,SN8,,,,,,,,,,,7.3590356,0.04892,0.029726,0.22,2026-11-11
DEMO-OPERATOR-01,9498809,2026-11-12T23:59:48.000Z,finney,SN8,,,,,,,,,,,7.5627744,0.04916,0.027354,0.21,2026-11-12
DEMO-OPERATOR-01,9506009,2026-11-13T23:59:48.000Z,finney,SN8,,,,,,,,,,,7.4953472,0.04952,0.031776,0.24,2026-11-13
DEMO-OPERATOR-01,9506009,2026-11-13T23:59:48.000Z,finney,SN8,,,,,,23.900505,,23.900505,,,7.4953472,0.04952,,,2026-11-13
`,
  },
  {
    name: 'demo-taostats-SN19.csv',
    text: `Coldkey,Block number,Timestamp,Network,Token,Transaction type,Debit amount,Credit amount,Extrinsic ID,Additional data,Total balance,Free balance,Staked balance,Locked balance,Reserved balance,Token price in USD,Token price in TAO,Daily income,Daily income USD,Date
DEMO-OPERATOR-01,9470010,2026-11-09T00:00:00.000Z,finney,SN19,,,,,,0,,0,,,4.0559271,0.02711,,,2026-11-09
DEMO-OPERATOR-01,9487567,2026-11-11T10:31:24.000Z,finney,SN19,token_swap,,38.2417,9487567-0012,TAO,,,,,,,0.02687,,,
DEMO-OPERATOR-01,9491609,2026-11-11T23:59:48.000Z,finney,SN19,,,,,,,,,,,3.9999337,0.02659,0.061337,0.25,2026-11-11
DEMO-OPERATOR-01,9498809,2026-11-12T23:59:48.000Z,finney,SN19,,,,,,,,,,,4.1244504,0.02681,0.057416,0.24,2026-11-12
DEMO-OPERATOR-01,9506009,2026-11-13T23:59:48.000Z,finney,SN19,,,,,,,,,,,4.0352576,0.02666,0.062548,0.25,2026-11-13
DEMO-OPERATOR-01,9506009,2026-11-13T23:59:48.000Z,finney,SN19,,,,,,38.423001,,38.423001,,,4.0352576,0.02666,,,2026-11-13
`,
  },
  {
    name: 'demo-taostats-SN41.csv',
    text: `Coldkey,Block number,Timestamp,Network,Token,Transaction type,Debit amount,Credit amount,Extrinsic ID,Additional data,Total balance,Free balance,Staked balance,Locked balance,Reserved balance,Token price in USD,Token price in TAO,Daily income,Daily income USD,Date
DEMO-OPERATOR-01,9470010,2026-11-09T00:00:00.000Z,finney,SN41,,,,,,0,,0,,,9.3970041,0.06281,,,2026-11-09
DEMO-OPERATOR-01,9496666,2026-11-12T16:51:12.000Z,finney,SN41,token_swap,,19.8327,9496666-0006,TAO,,,,,,9.9719088,0.06482,,,
DEMO-OPERATOR-01,9498809,2026-11-12T23:59:48.000Z,finney,SN41,,,,,,,,,,,9.9580632,0.06473,0.016237,0.16,2026-11-12
DEMO-OPERATOR-01,9506009,2026-11-13T23:59:48.000Z,finney,SN41,,,,,,,,,,,9.8293184,0.06494,0.017802,0.17,2026-11-13
DEMO-OPERATOR-01,9506009,2026-11-13T23:59:48.000Z,finney,SN41,,,,,,19.866739,,19.866739,,,9.8293184,0.06494,,,2026-11-13
`,
  },
  {
    name: 'demo-taostats-SN64.csv',
    text: `Coldkey,Block number,Timestamp,Network,Token,Transaction type,Debit amount,Credit amount,Extrinsic ID,Additional data,Total balance,Free balance,Staked balance,Locked balance,Reserved balance,Token price in USD,Token price in TAO,Daily income,Daily income USD,Date
DEMO-OPERATOR-01,9470010,2026-11-09T00:00:00.000Z,finney,SN64,,,,,,0,,0,,,7.3623081,0.04921,,,2026-11-09
DEMO-OPERATOR-01,9500709,2026-11-13T06:19:48.000Z,finney,SN64,token_swap,,31.6697,9500709-0009,TAO,,,,,,7.5241056,0.04971,,,
DEMO-OPERATOR-01,9506009,2026-11-13T23:59:48.000Z,finney,SN64,,,,,,,,,,,7.4287488,0.04908,0.033951,0.25,2026-11-13
DEMO-OPERATOR-01,9506009,2026-11-13T23:59:48.000Z,finney,SN64,,,,,,31.703651,,31.703651,,,7.4287488,0.04908,,,2026-11-13
`,
  },
  {
    name: 'demo-cointracker-transactions.csv',
    text: `Date,Type,Transaction ID,Received Quantity,Received Currency,Received Cost Basis (USD),Received Wallet,Received Address,Received Comment,Sent Quantity,Sent Currency,Sent Cost Basis (USD),Sent Wallet,Sent Address,Sent Comment,Fee Amount,Fee Currency,Fee Cost Basis (USD),Realized Return (USD),Fee Realized Return (USD),Transaction Hash
11/09/2026 07:23:36,RECEIVE,DEMO-001,8.32851627,TAO,,DEMO-OPERATOR-01,,,,,,,,,,,,,,
11/09/2026 12:43:12,FEE,DEMO-002,,,,,,,,,,DEMO-OPERATOR-01,,,0.0001,TAO,,,,
11/09/2026 23:59:48,RECEIVE,DEMO-003,0.00971235,ALPHA0,,DEMO-OPERATOR-01,,,,,,,,,,,,,,
11/10/2026 08:12:36,TRADE,DEMO-004,23.7835,SN8,,DEMO-OPERATOR-01,,,1.163726655,TAO,,DEMO-OPERATOR-01,,,0.0001098,TAO,,,,
11/10/2026 23:59:48,STAKING_REWARD,DEMO-005,0.028149,SN8,0.21,DEMO-OPERATOR-01,,,,,,,,,,,,,,
11/11/2026 10:31:24,TRADE,DEMO-006,38.2417,SN19,,DEMO-OPERATOR-01,,,1.027554479,TAO,,DEMO-OPERATOR-01,,,0.00011024,TAO,,,,
11/11/2026 23:59:48,STAKING_REWARD,DEMO-007,0.029726,SN8,0.22,DEMO-OPERATOR-01,,,,,,,,,,,,,,
11/11/2026 23:59:48,STAKING_REWARD,DEMO-008,0.061337,SN19,0.25,DEMO-OPERATOR-01,,,,,,,,,,,,,,
11/12/2026 16:51:12,TRADE,DEMO-009,19.8327,SN41,,DEMO-OPERATOR-01,,,1.285555614,TAO,,DEMO-OPERATOR-01,,,0.00011104,TAO,,,,
11/12/2026 23:59:48,STAKING_REWARD,DEMO-010,0.027354,SN8,0.21,DEMO-OPERATOR-01,,,,,,,,,,,,,,
11/12/2026 23:59:48,STAKING_REWARD,DEMO-011,0.057416,SN19,0.24,DEMO-OPERATOR-01,,,,,,,,,,,,,,
11/12/2026 23:59:48,STAKING_REWARD,DEMO-012,0.016237,SN41,0.16,DEMO-OPERATOR-01,,,,,,,,,,,,,,
11/13/2026 06:19:48,TRADE,DEMO-013,31.6697,SN64,,DEMO-OPERATOR-01,,,1.574300787,TAO,,DEMO-OPERATOR-01,,,0.00011301,TAO,,,,
11/13/2026 18:29:24,SEND,DEMO-014,,,,,,,1.712905728,TAO,,DEMO-OPERATOR-01,,,0.00010568,TAO,,,,
11/13/2026 23:59:48,STAKING_REWARD,DEMO-015,0.031776,SN8,0.24,DEMO-OPERATOR-01,,,,,,,,,,,,,,
11/13/2026 23:59:48,STAKING_REWARD,DEMO-016,0.062548,SN19,0.25,DEMO-OPERATOR-01,,,,,,,,,,,,,,
11/13/2026 23:59:48,STAKING_REWARD,DEMO-017,0.017802,SN41,0.17,DEMO-OPERATOR-01,,,,,,,,,,,,,,
11/13/2026 23:59:48,STAKING_REWARD,DEMO-018,0.033951,SN64,0.25,DEMO-OPERATOR-01,,,,,,,,,,,,,,
11/14/2026 10:27:12,TRADE,DEMO-019,,,,,,,0.413676532,TAO,,DEMO-OPERATOR-01,,,0.00011593,TAO,,,,
`,
  },
]

// Change only the fictional history. All five Taostats files stay byte-identical.
export function correctedExample(): Input[] {
  const original = sample[sample.length - 1]
  const lines = original.text.split('\n')
  lines[2] = '11/09/2026 12:43:12,SEND,DEMO-002,,,,,,,0.72,TAO,,DEMO-OPERATOR-01,,,0.0001,TAO,,,,'
  return [...sample.slice(0, -1), { name: 'demo-revised-history.csv', text: lines.join('\n') }]
}
