# openthai-doc

Thai documents to structured Markdown, entirely in the browser. Give it a page image and the OCR's word boxes; it
returns the page in reading order, with tables as cell grids (spans included) and as HTML tables inside the Markdown.

- **No trained model.** Tables come from the ruling lines in the image and the layout of the words, so the package is
  under 60 kB of JavaScript: no model weights to download, no GPU.
- **On the device.** It runs in a browser page, a Web Worker or Node. Invoices, forms and IDs never leave the machine.
- **Any OCR.** [openthai-line-ocr](https://github.com/Chainucha/openthai-line-ocr) (a TypeScript port of iApp's
  OpenThai OCR) is the intended engine, but anything that gives words with boxes works.
- **Turned and skewed pages.** With openthai-line-ocr, tables are found on the upright image the OCR read, so a page
  scanned sideways or at an angle gives the same tables as a straight one.

<!-- TODO: before/after image: an invoice scan next to its rendered Markdown table. -->

## Install

```bash
npm install openthai-doc
```

With the OCR engine:

```bash
npm install openthai-doc openthai-line-ocr onnxruntime-web
```

## Use

### With openthai-line-ocr

Pass `readPage`'s result straight in:

```ts
import * as ort from "onnxruntime-web/wasm";
import { fetchModelFiles, loadModels, readPage } from "openthai-line-ocr";
import { readDocument } from "openthai-doc";

const models = await loadModels(ort, await fetchModelFiles(), { executionProviders: ["wasm"] });
const page = await readPage(image, models, { keepImage: true }); // image: ImageData or any RGBA pixels
const doc = readDocument(page);

doc.markdown; // the page in reading order, tables as HTML
doc.tables;   // cell grids, in the pixels of page.upright
doc.blocks;   // text and table blocks in reading order
```

### With any other OCR

Call the steps yourself. All boxes must be in the pixels of the image you pass in:

```ts
import { detectTables, grayFromRgb, place, textLayer, toMarkdown } from "openthai-doc";

const text = textLayer(lines);          // lines: { text, box, words: { text, box }[] }[], boxes [x0, y0, x1, y1]
const gray = grayFromRgb(rgb);          // rgb: { data, width, height }, 3 bytes per pixel (grayFromBgr for BGR)
const tables = detectTables(gray, text);
const markdown = toMarkdown(place(text, tables));
```

`detectTables` is pure and synchronous.

### Output

```ts
type Document = {
  markdown: string;   // the page, tables as HTML <table> with rowspan/colspan
  blocks: Block[];    // { kind: "text", top, text } | { kind: "table", top, table, cells }
  tables: Table[];    // { box, rows, cols, cells: { r, c, rs, cs, box }[] }
  text: TextLayer;    // the OCR lines the tables were built from
};
```

### Options

`detectTables(gray, text, opts)` and `readDocument(page, opts)` take:

| Option | Default | What it does |
|---|---|---|
| `list` | `false` | Splits a ruled row whose first cell lists several numbered items (`1.`, `1.1`, `2`) into one row per item. |
| `contrast` | `12` | How much darker (0-255) than its surroundings a pixel must be to count as part of a ruling line. Lower finds fainter rules. |
| `aligned` | `true` | Also finds tables from text alignment alone, with no rules and no shaded header. |

## How it finds tables

1. **Ruling lines.** A pixel is part of a line when it is clearly darker than the pixels a few pixels away on both
   sides. This finds grey rules on white and borders on coloured header fills alike. Runs of such pixels become line
   segments.
2. **Ruled tables.** Segments that touch form a group. A group with at least two horizontal and two vertical lines is
   a table. Cells with no border between them merge into spanning cells. Boxes that touch (label-value boxes above an
   item table) are cut apart where their column lines stop lining up.
3. **Header-band tables.** Invoices often have no vertical rules. A light shaded band holding at least three labels
   gives the columns, and the text lines below give the rows. A wrapped description joins the row above it.
4. **Aligned tables.** With no rules and no shaded header, columns of text that line up across several rows still
   make a table.

The full rules are in the comment at the top of [`src/tables.ts`](src/tables.ts).

## Results

<!-- TODO: table and cell accuracy on the benchmark pages, against a trained table model. -->

Results will be published here.

## Limits

- Faint grey rules near the `contrast` threshold, and white rules on a dark header, can be missed.
- A totals box touching the item table can be read as part of it.
- `contrast` was tuned on 32 pages and needs calibrating on more.

Pages that read wrong are the most useful bug reports. See [CONTRIBUTING.md](CONTRIBUTING.md).

## Development

```bash
npm ci
npm test
npm run typecheck
```

`npm run bench -- <cache dir> <out dir> [--list]` runs the detector over cached OCR pages (one JSON per page:
`{ page: <image path>, lines: [{ text, bbox, words: [{ text, bbox }] }] }`) and writes one `.md` and one
`.tables.json` per page.

`npm run check-pages -- <openthai-line-ocr dir> <model dir> [--expect=<dir>] <page.png ...>` runs the real OCR into
`readDocument` on each page as given, turned 90/180/270 degrees and skewed +4/-3 degrees, and reports whether the
tables match the straight page. `--expect` also compares the straight page's Markdown with bench output.

The benchmark pages are real documents and stay outside this repo. Only synthetic or redacted pages may be committed.

## Related

- [openthai-line-ocr](https://github.com/Chainucha/openthai-line-ocr): the OCR engine, iApp's line OCR in TypeScript.
- [OpenThai OCR](https://huggingface.co/iapp/OpenThai2.2-OCR-Text-20261127) by iApp Technology: the model behind it.

## License

Apache-2.0. See [LICENSE](LICENSE).
