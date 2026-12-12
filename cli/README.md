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

| Exit | Meaning                                                                                                                        |
| ---- | ------------------------------------------------------------------------------------------------------------------------------ |
| 0    | Review completed. With `--check`, there are no `check` or `review` findings or lost links. Informational findings are allowed. |
| 1    | Review completed under `--check` with a `check` or `review` finding or a lost link. Any requested workbook was written.        |
| 2    | The command, input, analysis or output failed. Diagnostics go to stderr.                                                       |

The `--json` output uses `schemaVersion: 1`. The `comparison` field is `compared`, `taostats-only`, `scope-paused` or `no-eligible-history`. Standard output stays available for the summary when a workbook is requested. Use `--help` for all switches.

## Select one wallet from a mixed history

If CoinTracker history contains several wallet labels, comparison can pause. Confirm which **Sent Wallet** or **Received Wallet** label belongs to the single Taostats coldkey and network, then pass that label once. The selection applies across all supplied histories. If two accounts use the same label, export one account separately.

**Shell history and process listings may expose command arguments, including labels and paths.** Use the offline browser edition if those arguments need to stay private. The CLI never prints wallet labels in summaries or diagnostics.

```sh
node subnet-books.mjs --tracker-wallet "Example wallet" -- tao.csv history.csv
```

Match the spelling, case and internal whitespace exactly. The CSV reader trims outer whitespace. Use `--tracker-wallet="-Example"` for a label starting with a dash. An absent label, a missing history or multiple Taostats accounts cause exit 2 before any workbook is created.

With `--tracker-wallet`, the text summary adds a **Scope** line. JSON adds a `scope` object with counts across the CoinTracker files.

- `sourceRows` counts every original history record. It equals `selected` plus `omitted`.
- `omitted` includes `outside` rows belonging to other wallets and `unassigned` rows with missing or unreliable labels.
- `partial` is a subset of `selected`. Cross-wallet transfers and other rows with uncertain ownership stay in the review with the unassigned details withheld. They do not contribute to automatic links.

`rows.total` counts Taostats rows plus selected history rows. `rows.excluded` counts records marked as excluded in that review, including partial rows. Unassigned and partial rows generate review findings, so `--check` exits 1. Outside rows alone do not trigger findings.

## Compare a revised CoinTracker history

Supply the original Taostats reports and **old** CoinTracker history after `--`. Put each replacement CoinTracker CSV before `--` with its own `--compare-history` option. Together these files replace **all** old history. The CLI keeps the original Taostats bytes in memory for both reviews.

```sh
node subnet-books.mjs --compare-history new.csv -- tao.csv old.csv
node subnet-books.mjs --compare-history jan.csv --compare-history feb.csv \
  --check --json --workbook updated.xlsx -- tao.csv sn19.csv old.csv
```

Use matching date ranges, one Taostats coldkey and network, and each original Taostats file once. Both reviews need eligible CoinTracker records. For mixed histories, pass `--tracker-wallet LABEL` once to apply the same selection to both. Different wallet labels, paused comparisons, a Taostats file supplied as a replacement or `--sample` cause exit 2 before export. If neither history has wallet labels on eligible rows, the CLI warns on stderr. Check that both cover the same wallet.

The usual summary and any workbook describe the **replacement review**. The additional text counts and JSON `revision` object compare CoinTracker candidate links for the same original Taostats line and amount type.

- `stable` counts amounts with a candidate in both reviews. The linked history row can change.
- `added` and `lost` count amounts with a candidate only in the new or only in the old history, respectively. Taostats swap pairs are separate.
- `beforeFindings` and `afterFindings` count findings across all severities, including informational findings. Each group counts once.

`--check` exits 1 for any lost link or any `check` or `review` finding in the replacement review. Earlier findings alone do not cause exit 1. Each review has its own file, byte and row limits, including the retained Taostats reports.

## Inputs and workbooks

Use uncompressed UTF-8 CSVs on local storage, with a combined limit of 256 files, 36 MiB and 150,000 data rows. The parser accepts a UTF-8 BOM. Supply regular files directly. The CLI rejects directory, final symlink, URL and UNC inputs. It requires at least one usable Taostats record. Numbered ALPHA labels keep their original interpretation. The command reads the named inputs and uses the embedded sample only when requested. It performs no account discovery, credential lookup, network request or directory scan.

The default command writes only to stdout. `--workbook PATH` creates a new `.xlsx` at the explicit destination. It refuses existing files and symlinks and requests owner-only file permissions on POSIX. Redacted copies alias filenames, wallet identifiers and transaction references, and withhold file hashes. Times, amounts, assets and line numbers remain visible and can identify activity.

The CLI assembles the workbook in memory before opening the destination. A forced process termination during the final write can leave a partial file at that path.

For a private workbook containing original identifiers, explicitly request full details.

```sh
node subnet-books.mjs --full --workbook private-review.xlsx -- "TAO report.csv" "history.csv"
```

The command warns on stderr before writing a full workbook. That file can contain wallet identifiers, original filenames, transaction references and hashes of the original CSV bytes. Both summary formats contain counts and coverage only. CLI workbooks start with open findings and empty review notes.

With a wallet selection, even a full workbook uses generic filenames and withholds omitted rows and other wallets' transfer details. It identifies the chosen label, coldkey and network. Each full file hash still covers the entire original CSV, including omitted records. Input limits also apply before selection.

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
