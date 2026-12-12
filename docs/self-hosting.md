# Host the local checker

Subnet Books runs in the browser. A static file server can distribute the checker to a team without receiving its CSVs. A single person can skip the server, extract `subnet-books.zip` and open **Subnet Books.html**.

## Serve a release

Download **subnet-books-static.zip** and **SHA256SUMS** from the [same release](https://github.com/CairnWorks-1/subnet-books/releases). From a new directory containing those two files, verify the archive before extracting it. On Linux with standard command-line tools, use the following commands.

```sh
grep '  subnet-books-static.zip$' SHA256SUMS | sha256sum --check -
unzip -n subnet-books-static.zip -d site
python3 -m http.server 8020 --bind 127.0.0.1 --directory site
```

Expect `subnet-books-static.zip: OK` from the first line. Stop if verification fails. The checksum tests file integrity. Trust the release source separately. Open [the local demo](http://127.0.0.1:8020/?demo=1) on the same computer. Press Ctrl+C in the terminal when finished. The Python example is a loopback preview.

For a team, copy the four files in `site/` to the same folder on an existing **HTTPS** static host. Serve the directory with its trailing slash and `index.html` as the directory index. Use UTF-8 HTML and the usual PNG and ZIP content types. A trusted browser context is required for SHA-256 file fingerprints. Plain HTTP on a LAN address can disable this API.

- `index.html` contains the checker, worker, styles, fonts and license notices.
- `registration-check.html` explains how to distinguish a registration payment from a fee.
- `subnet-books.zip` provides the disconnected edition, command line and fictional exercises.
- `cover.png` is the share image.

## Check the installation

1. Open the demo and confirm 58 fictional rows, four findings and 28 history candidates.
2. Select **Compare update** and **Compare example**. Expect one new link, no lost links and 28 still linked.
3. Return to the example and export a redacted workbook. Download the offline edition, extract it and try the files in `monthly-review/` as a separate review.
4. Inspect your browser’s Network panel while reviewing a file. The packaged checker should make no network requests for the review or workbook.

Keep the HTML intact. Automatic HTML minification, analytics injection or a conflicting Content Security Policy can break the embedded script hash or worker. The production checker specifies `connect-src 'none'`. The server can still log page and download requests. Explicit links to guides, source code, custom work and voluntary support can open other sites. The separate Cairn Works contact form and payment page are outside this archive.

## Build from the source

Use the release tag and Node.js 22.12 or newer. From the repository root, run `npm ci`, `npm test` and `npm run build`. Installation needs access to npm. The static archive is in `out/release/`. Publish only the four files from that archive. Keep real exports, notes, local test data and workbooks outside the web root. Serve the production build for daily use.
