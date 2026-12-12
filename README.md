# Subnet Books

**Find gaps between Taostats reports and CoinTracker history.** Compare Bittensor CSVs locally, follow each finding back to the original lines and export an Excel workbook for a second reviewer.

[Open the checker](https://subnet-books.cairnworks.here.now/) · [Watch the 32-second walkthrough](https://subnet-books.cairnworks.here.now/walkthrough.html) · [Try fictional data](https://subnet-books.cairnworks.here.now/?demo=1) · [Download the offline edition](https://github.com/CairnWorks-1/subnet-books/releases/latest/download/subnet-books.zip) · [See the sample workbook](https://github.com/CairnWorks-1/subnet-books/releases/latest/download/subnet-books-example.xlsx)

## Start with a fee that looks right

A network fee can be present while the separate registration debit is missing. [CoinTracker documented this symptom](https://feedback.cointracker.com/product-feedback/p/tao-registration-burn-missing-for-bittensor-subnet-registrations). The example below uses invented data.

| What happened | Taostats | CoinTracker history |
| --- | --- | --- |
| Miner registration on SN19 | Line 4 debits 0.72 TAO | No matching outgoing amount |
| Network fee on the same operation | Line 5 debits 0.0001 TAO | Line 3 records a 0.0001 TAO fee |

Start by checking the selected wallet and filters. A difference between two files is a reason to inspect the underlying activity. The checker never modifies the original records.

[![Example review showing the registration debit, its network fee and three linked source rows](docs/review.png)](https://subnet-books.cairnworks.here.now/?demo=1)

The six example CSVs contain 58 records. Expect four findings, four pairs of swap entries and 28 amount links across the two exports. [Work through the four findings](docs/example.md) to see how the result changes. There is also a [printable registration guide](https://subnet-books.cairnworks.here.now/registration-check.html).

## Check your own files

1. Pick **one coldkey, one network and the same UTC dates** for both services. Download a [Taostats report](https://taostats.io/blog/how-to-export-tao-tax-report) for TAO and each relevant subnet. Check how much history your plan includes.
2. If you have CoinTracker, export the filtered [transaction history](https://support.cointracker.com/hc/en-us/articles/10817672153617-Export-your-transaction-history-from-CoinTracker) with `Date` and `Type` headings. The CSV template for adding transactions has a different layout.
3. Extract the CSVs. In the checker, choose them together and select **Review files**. Without CoinTracker you can still check Taostats for duplicate rows, incomplete swaps and missing prices.
4. Inspect the evidence for each finding. Record a decision, then save the notes locally if you want to continue later. Load the same files in the same order with the same matching options to restore them.
5. Export a redacted workbook first. The full workbook includes sensitive details. Keep the original downloads so the file IDs and line numbers can be checked.

## Did a replacement export fix it?

Choose **Compare update** and supply the complete replacement set of CoinTracker CSVs. Subnet Books reuses the Taostats files, checks their SHA-256 fingerprints and holds the matching options constant. A link can be new, lost or still present. A different history row can support a link that stayed present.

In the [fictional demo](https://subnet-books.cairnworks.here.now/?demo=1), choose **Compare update** then **Compare example**. You should see 1 new candidate for the 0.72 TAO debit, 0 lost and 28 still linked. Verify the separate fee in the original evidence. Three unrelated findings remain open.

For your own files, save any notes before opening the updated review. Opening it clears decisions from the previous run. Compare the two workbooks against the originals. A lower finding count alone cannot prove that an export is complete.

### When several wallets share a history

Confirm which CoinTracker label belongs to your Taostats coldkey. The checker can limit the review to that label and show how many rows it left out. It sets aside transfers between labels for manual review. If two accounts share a label, export the accounts separately. [Try the two-wallet case](examples/monthly-review/README.md) with three invented CSVs.

## How the comparison works

- Quantities are compared as exact decimals. Debits, credits and fees are separate. Amounts in Excel are text to preserve precision.
- A candidate needs a compatible asset, direction, quantity and UTC time at the precision shared by both exports. A minute can match a second within that minute. A date alone cannot identify a movement. The tool leaves ambiguous matches unresolved.
- A swap pair requires opposing entries on reciprocal assets with a shared coldkey, network, block and extrinsic. Cross-export links are candidates. Neither service's internal ID proves that the two rows identify the same transfer.
- Numbered ALPHA labels stay separate from subnet symbols unless you explicitly confirm their meaning for the selected export. ALPHA0 always stays separate from TAO.
- Invalid rows and suspected overlaps remain visible for inspection. The checker keeps them out of automatic totals and links. Multiple account labels can pause comparison. A missing file, filter or unsupported layout can explain a gap.
- Use UTF-8, comma-separated reports. A review supports up to 256 files, 36 MiB combined and 150,000 data rows. Large reviews can need substantial memory.

The implementation draws on published formats and synthetic tests. Private live-account exports have not been verified. Provider changes can affect compatibility. This tool cannot establish completeness, determine cost basis, value assets or provide tax advice.

## Privacy

The production checker processes files in the browser. Its content security policy blocks network connections from the checker. There is no account, wallet connection, analytics script or remote price lookup. As with any website, loading a page sends a request to its host. The custom work contact form runs on a separate page.

For a disconnected review, [download the ZIP and its checksums](https://github.com/CairnWorks-1/subnet-books/releases/latest), extract it, then open **Subnet Books.html** in a modern desktop browser. The example, worked guide and workbook export work locally.

Redaction replaces identifiers and withholds your notes. Amounts, times, common assets and decisions remain visible and may identify activity. Inspect the workbook before sharing. Notes files are plain text. Resetting the checker does not remove files you saved.

To serve the same local checker over your own network, see the [static hosting guide](docs/self-hosting.md). A web server can serve the application without receiving CSV uploads.

## Offline command line

With Node.js 22.12 or newer, use the standalone file from the [latest release](https://github.com/CairnWorks-1/subnet-books/releases/latest).

```sh
node subnet-books.mjs --sample --json
node subnet-books.mjs --workbook review.xlsx -- tao.csv sn19.csv history.csv
node subnet-books.mjs --compare-history replacement.csv -- tao.csv sn19.csv history.csv
```

A new workbook is redacted by default. The CLI refuses existing destinations. See the [CLI guide](cli/README.md) for exit codes, JSON output and local file controls.

![Terminal session showing the 58-row fictional review and a Taostats-only workbook export](docs/cli.png)

## Develop and verify

```sh
npm ci
npm test
npm run build
node scripts/check-release.mjs
npm run dev
```

The build type-checks the app and CLI, packages the browser edition into `dist/index.html`, and tests the bundled CLI against the example. The offline ZIP, CLI, static site, example adapter, example workbook and SHA-256 checksums are in `out/release/`. The release check verifies the archive contents, checksums, embedded scripts and example results. Run it on your own build. The production checker has a stricter network policy than the development server.

If a header fails, [open an issue](https://github.com/CairnWorks-1/subnet-books/issues/new) with column names and an invented example. Never post real account records or private files. [Source notes for the registration guide](docs/guide-sources.md) explain the worked example.

## Cairn Works

Subnet Books is free under the [MIT license](LICENSE). Cairn Works developed and tested the software with OpenAI Codex. The project is independent of Taostats, CoinTracker and the Bittensor network.

[Run the sample adapter](examples/adapter-proof/README.md) on three fictional rows. It preserves two movements in the same minute, reports their net change and rejects an ambiguous line.

[Request a custom CSV adapter](https://subnet-books.cairnworks.here.now/studio.html) for an agreed format, tests and instructions. A small first milestone starts at US$125. [Voluntary support](https://subnet-books.cairnworks.here.now/support.html) is separate and unlocks no features.
