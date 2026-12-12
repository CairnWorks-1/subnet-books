# One wallet, two movements

**Cairn Works · Offline CSV adapter sample**

At 09:00 the fictional wallet receives 0.3 TAO and sends 0.301 TAO. The ledger must keep both movements. The next line contains two positive amounts, so it belongs in the error report. The accepted rows change the balance by **−0.001 TAO**.

## Try the acceptance test

Use Node.js 22 or newer. Unzip the sample, open a terminal in the folder containing this README and run the preview. No package install, account or network connection is needed.

```sh
node convert.mjs example.csv
```

The preview prints both CSVs without writing files. **Exit code 2 is expected** because the example deliberately includes one rejected row.

```text
Read 3 | Accepted 2 | Rejected 1
Received 0.3 TAO | Sent 0.301 TAO | Net -0.001 TAO
```

To verify the example and the edge cases automatically, run the tests. They compare both saved CSVs byte for byte with the files in [expected](expected/) and clean up their own temporary folders.

```sh
node --test convert.test.mjs
```

To save your own copy of the results, choose a **new** folder inside an existing directory.

```sh
node convert.mjs example.csv --out review
```

This creates only `review/converted.csv` and `review/errors.csv`. The converter leaves the input untouched and refuses to reuse any existing output path. Use a different folder name for each run. Run `node convert.mjs --help` for a reminder.

## Follow a row

The input is [example.csv](example.csv). The header counts as line 1. Keep this sample fictional. Leave out real records, personal details, wallet addresses and keys.

```csv
UTC,In,Out
2031-04-05 09:00,0.3,0
2031-04-05 09:00,,0.301
2031-04-05 09:01,2,1
```

| Source line | Decision | Effect on accepted totals |
| --- | --- | --- |
| 2 | Copy `UTC` to `Date`. Set `Type` to `RECEIVE` and fill the received quantity and currency. | +0.3 TAO |
| 3 | Keep the same minute. Set `Type` to `SEND` and fill the sent quantity and currency. | −0.301 TAO |
| 4 | Write `4,both_positive` to [errors.csv](expected/errors.csv). | Excluded |

[converted.csv](expected/converted.csv) keeps input order, duplicate rows and the original digits of each positive quantity. The unused quantity and currency stay blank. Totals use integer billionths of a TAO and never round.

```csv
Date,Type,Received Quantity,Received Currency,Sent Quantity,Sent Currency
2031-04-05 09:00,RECEIVE,0.3,TAO,,
2031-04-05 09:00,SEND,,,0.301,TAO
```

## Rules and errors

This sample accepts a single UTF-8 CSV up to 1 MiB, with an optional byte order mark and the exact headings `UTC,In,Out`. Standard double-quoted fields are allowed. Each record occupies one physical line. LF, CRLF and CR endings work. Output is UTF-8 with LF endings and a final newline.

The converter reports the first failed check on each rejected line in this order.

| Reason | What to check |
| --- | --- |
| `blank_line` | An empty line counts as a row. A single final newline is fine. |
| `column_count` | Supply exactly three fields, including any empty field. |
| `invalid_utc` | Use a real UTC calendar minute in `YYYY-MM-DD HH:mm`, years 0001–9999, hours 00–23. Omit seconds and offsets. |
| `invalid_in`, `precision_in` | Leave `In` empty or use digits with an optional decimal point and one to nine fractional digits. Omit signs, spaces, grouping and exponents. |
| `invalid_out`, `precision_out` | Apply the same rule to `Out`. |
| `both_positive`, `neither_positive` | Exactly one amount must be positive. Leave the other side blank or zero. |

A run exits with **0** when all rows pass and **2** when any rows are rejected. With `--out`, both CSVs include their headings even if there are no rows beneath them. Review every rejection before relying on totals.

Exit **1** means the run failed. Invalid encoding, header, missing data rows or broken quoting stop the whole conversion before saving. A file access error can also stop the run. If a write fails partway through, discard that incomplete output folder.

## Scope

This is one invented layout and a neutral ledger for review. It assumes one wallet and TAO only. It performs no matching, fee inference, valuation, tax classification or recovery of missing records. It provides no financial or tax advice. No affiliation with a wallet, explorer or tax software provider is implied. Compatibility with any third-party importer is unverified.

[MIT License](LICENSE) · Copyright 2026 Cairn Works
