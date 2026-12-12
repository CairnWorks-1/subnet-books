# Kiln operations · September close

On 30 September 2034, Taostats shows two debits on extrinsic `58420-6`. A reviewer has a CoinTracker history and a corrected copy. Which lines support each debit? All records, labels, references and prices in this exercise are invented. Times are UTC. The exercise covers evidence matching.

## Trace four pitfalls

1. **A different wallet sent the same amount.** Line 2 of each history shows `Kiln reserve` sending 1.73625 TAO at the exact second of the registration. The unfiltered CLI pauses with 0 links. For this case, pair `paper-kiln-coldkey` on `fixture-net` with **Kiln operations**. That selection puts line 2 outside the review.

2. **Two selected rows yield one eligible row.** Of the 4 history rows, 2 are selected (lines 3 and 4), 1 is outside (line 2) and 1 is unassigned (line 5 has no wallet label). Line 4 is a transfer from reserve to operations. Its 0.2146 TAO receipt stays visible for manual review. The sending side and fee are withheld. This partial row counts inside the 2 selected. It and the unassigned receipt account for 2 review findings in both runs.

3. **A fee candidate leaves the registration open.** The original history supplies only the fee on line 3. The correction adds the registration under Sent Quantity and preserves the fee under Fee Amount. Read the two Taostats debits separately in the workbook’s **Ties** sheet. The header is line 1 in every CSV.

   | Taostats evidence | Original history candidate | Corrected history candidate |
   | --- | --- | --- |
   | `taostats.csv` line 2 · registration, 1.73625 TAO | Unmatched · 1 registration check | `history-corrected.csv` line 3 · `sent` |
   | `taostats.csv` line 3 · fee, 0.000084 TAO | `history-before.csv` line 3 · `fee` | `history-corrected.csv` line 3 · `fee` |

   The corrected workbook has **2 candidate links to 1 history row** and 0 registration checks. The two Taostats debits total **1.736334 TAO** in each run. Each link accounts for one component of that total.

4. **Loading both histories gives the fee two candidates.** Both versions contain the fee on line 3. Importing both together produces 1 ambiguous-fee finding, leaves 0 fee links and retains only 1 sent link. Keep each history with its own workbook so a reviewer can tell which version supplied line 3.

## Reproduce the review

**CLI.** Extract the case and place the release’s `subnet-books.mjs` beside the CSVs. From that directory, run with Node.js 22.12 or later. Each command creates a new redacted workbook. Use fresh output names for a repeat run.

```sh
node subnet-books.mjs --tracker-wallet "Kiln operations" --workbook before.xlsx -- taostats.csv history-before.csv
node subnet-books.mjs --tracker-wallet "Kiln operations" --compare-history history-corrected.csv --workbook corrected.xlsx -- taostats.csv history-before.csv
```

**Browser.** In the extracted offline edition, open `Subnet Books.html`. Click **Choose CSV files** and add `taostats.csv` first, then `history-before.csv`. Select **Review files**, **Kiln operations**, then **Review wallet**. Export the first workbook. Select **Compare update**, choose just `history-corrected.csv`, then select **Compare history**. Expect 1 new candidate, 0 lost, 1 still linked and a drop from 3 findings to 2. After saving any notes, choose **Open updated review** and export the second workbook. Import order makes `f1` the Taostats file and `f2` the active history in each workbook.

**Automated check.** From the extracted case directory, supply the local Subnet Books checkout with its installed dependencies and release CLI. The script exercises the browser engine’s wallet chooser, the row evidence and the packaged CLI for both versions. It also tests the accidental combined import. An optional second path selects a different copy of the release CLI.

```sh
node verify.mjs /path/to/subnet-books
```
