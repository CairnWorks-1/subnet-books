# Cairn Works Subnet Books CLI

Review Taostats tax-report CSVs for a Bittensor wallet and network. Add the corresponding CoinTracker transaction history CSV to compare records across exports. The command prints counts and can write an evidence workbook. It runs offline with Node.js 22.12 or newer.

## Run a review

Try the fictional data embedded in the single-file edition.

```sh
node subnet-books.mjs --sample
```

Review local exports and create a redacted workbook. Supply each path as a separate argument. The destination directory must already exist.

```sh
node subnet-books.mjs --workbook review.xlsx -- "TAO report.csv" "SN19 report.csv" "history.csv"
```

Print one JSON object and use the exit status in a script. The `--` ends option parsing, including for a filename beginning with a dash.

```sh
node subnet-books.mjs --json --check -- "-operator-export.csv" "history.csv"
```

The count summary identifies the source as sample or imported records and reports coverage, eligible and excluded rows, findings by severity, swap pairs and CoinTracker links. A Taostats-only run can check the source records without a cross-source comparison. Counts describe only the supplied files.

| Exit | Meaning                                                                                                                  |
| ---- | ------------------------------------------------------------------------------------------------------------------------ |
| 0    | Review completed. With `--check`, the report has zero `check` and `review` findings. Informational findings are allowed. |
| 1    | Review completed under `--check` with at least one `check` or `review` finding. Any requested workbook was written.      |
| 2    | The command, input, analysis or output failed. Diagnostics go to stderr.                                                 |

The `--json` output uses `schemaVersion: 1`. The `comparison` field is `compared`, `taostats-only`, `scope-paused` or `no-eligible-history`. Standard output stays available for the summary when a workbook is requested. Use `--help` for all switches.

## Inputs and workbooks

Use uncompressed UTF-8 CSVs on local storage, with a combined limit of 256 files, 36 MiB and 150,000 data rows. The parser accepts a UTF-8 BOM. Supply regular files directly. The CLI rejects directory, final symlink, URL and UNC inputs. It requires at least one usable Taostats record. Numbered ALPHA labels keep their original interpretation. The command reads the named inputs and uses the embedded sample only when requested. It performs no account discovery, credential lookup, network request or directory scan.

The default command writes only to stdout. `--workbook PATH` creates a new `.xlsx` at the explicit destination. It refuses existing files and symlinks and requests owner-only file permissions on POSIX. Redacted copies alias filenames, wallet identifiers and transaction references, and withhold file hashes. Times, amounts, assets and line numbers remain visible and can identify activity.

The CLI assembles the workbook in memory before opening the destination. A forced process termination during the final write can leave a partial file at that path.

For a private workbook containing original identifiers, explicitly request full details.

```sh
node subnet-books.mjs --full --workbook private-review.xlsx -- "TAO report.csv" "history.csv"
```

The command warns on stderr before writing a full workbook. That file can contain wallet identifiers, original filenames, transaction references and hashes of the original CSV bytes. Both summary formats contain counts and coverage only. CLI workbooks start with open findings and empty review notes.

## Run from source or build the offline edition

From the repository root with its dependencies installed, run the TypeScript source and integration tests using the local tsx loader. These shell commands disable tsx's transform cache.

```sh
TSX_DISABLE_CACHE=1 node --import tsx cli/subnet-books.ts --sample --json
TSX_DISABLE_CACHE=1 node --import tsx --test tests/cli.test.ts
```

The release build uses the local esbuild binary, the existing engine and exporter, and the installed `big.js` and `fflate` packages.

```sh
./node_modules/.bin/esbuild cli/subnet-books.ts --bundle --platform=node --format=esm --target=node22.12 --outfile=subnet-books.mjs
node subnet-books.mjs --sample --check
```

The sample check exits 1 with two check findings and two review findings. The generated `.mjs` contains the sample, reconciliation engine, workbook exporter and package dependencies. An operator needs only that file and Node.js 22.12 or newer.
