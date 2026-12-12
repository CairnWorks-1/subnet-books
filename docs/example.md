# Check the four sample discrepancies

The six demo files contain 58 fictional records for `DEMO-OPERATOR-01` from 9 to 14 November 2026 UTC. Open them together to see four findings. The checker pairs four swaps and matches 28 amounts with CoinTracker, including ten daily income entries worth $2.20 in total.

To try the first change without editing any files, open **Try example** and choose **Compare update** then **Compare example**. One new outgoing candidate appears, the other 28 stay linked and three findings remain open. You can return to the unchanged example.

Work on copies of the **demo files only**. Count the header as line 1. Each code block below is one complete CSV row. Save the copies as plain text and keep the trailing commas.

## 1. Restore the registration debit

In `demo-taostats-TAO.csv`, lines 4 and 5 show a 0.72 TAO registration and a 0.0001 TAO fee on the same transaction. Only the fee reached `demo-cointracker-transactions.csv`. Replace line 3 of that CoinTracker file with this row to record both amounts separately.

```csv
11/09/2026 12:43:12,SEND,DEMO-002,,,,,,,0.72,TAO,,DEMO-OPERATOR-01,,,0.0001,TAO,,,,
```

After reloading, confirm two things in the new workbook. The TAO registration total should still include 0.72. In Ties, look for both the 0.72 outgoing amount and the separate 0.0001 fee. A finding can also disappear if a source row drops out. Line and finding IDs can change, so check the UTC time, action, asset and amount against the originals.

## 2. Restore the receiving side of the SN41 swap

Line 17 of `demo-taostats-TAO.csv` shows 0.413676532 TAO leaving for SN41. Both exports lack the matching 5.8 SN41 credit. Append this row to `demo-taostats-SN41.csv` as line 7.

```csv
DEMO-OPERATOR-01,9509146,2026-11-14T10:27:12.000Z,finney,SN41,token_swap,,5.8,9509146-0005,TAO,,,,,,10.6122295166,0.07132354,,,
```

Replace line 20 of `demo-cointracker-transactions.csv` with the complete trade.

```csv
11/14/2026 10:27:12,TRADE,DEMO-019,5.8,SN41,,DEMO-OPERATOR-01,,,0.413676532,TAO,,DEMO-OPERATOR-01,,,0.00011593,TAO,,,,
```

## 3. Fill the missing SN19 price

The SN19 quantity matches. Its USD price is blank. Replace line 3 of `demo-taostats-SN19.csv` with this row containing the fictional quote of $4.0420541 per unit.

```csv
DEMO-OPERATOR-01,9487567,2026-11-11T10:31:24.000Z,finney,SN19,token_swap,,38.2417,9487567-0012,TAO,,,,,,4.0420541,0.02687,,,
```

## 4. Remove the extra demo entry

Line 4 of `demo-cointracker-transactions.csv` contains `DEMO-003`, an extra 0.00971235 ALPHA0 receipt inserted for this exercise. Delete that line last so the earlier line numbers stay valid. The checker leaves ALPHA0 separate from TAO. Real root staking records need independent verification.

Load the six revised files together. Expect **58 records, five paired swaps, 30 matched amounts and zero findings**. This checks the supplied rows only.
