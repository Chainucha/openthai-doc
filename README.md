# openthai-doc

Table structure for OCR output, without a trained model. You give it the page image and the OCR's word boxes; it
returns tables as cell grids with spans, and the page as Markdown with HTML tables.

It doesn't depend on any OCR engine. [openthai-line-ocr](https://github.com/Chainucha/openthai-line-ocr) is the
intended one, but any OCR that gives words with boxes works.

## Use

```ts
import { detectTables, grayFromRgb, place, textLayer, toMarkdown } from "openthai-doc";

const text = textLayer(lines);         // lines: { text, box, words: { text, box }[] }[], boxes [x0, y0, x1, y1]
const gray = grayFromRgb(rgb);         // rgb: { data, width, height }, 3 bytes per pixel
const tables = detectTables(gray, text);
const markdown = toMarkdown(place(text, tables));
```

`detectTables` is pure and synchronous. All boxes must be in the pixels of the image you pass in.

## How it finds tables

1. **Ruling lines.** A pixel is part of a line when it is clearly darker than the pixels a few pixels away on both
   sides. Runs of such pixels become line segments.
2. **Ruled tables.** Segments that touch form a group. A group with at least two horizontal and two vertical lines is a
   table. Cells with no border between them merge into spanning cells.
3. **Header-band tables.** Invoices often have no vertical rules. A light shaded band holding at least three labels
   gives the columns, and the text lines below give the rows.

`detectTables(gray, text, { list: true })` also splits a ruled row whose first cell lists several numbered items into
one row per item.

The full rules are in the comment at the top of `src/tables.ts`.

## Benchmark

`npm run bench -- <cache dir> <out dir> [--list]` runs the detector over cached OCR pages (one JSON per page:
`{ page: <image path>, lines: [{ text, bbox, words: [{ text, bbox }] }] }`). It writes one `.md` and one `.tables.json`
per page.

The test pages and their typed truth are internal documents. They stay outside this repo, and are scored there.
Only synthetic or redacted pages may be committed here.

## Status

- [x] Moved from the bake-off (`layoutnet/server/engines/rules.ts`, `place.ts`). Output is byte-for-byte the same on
      all 32 bake-off pages, with and without `list`.
- [ ] openthai-line-ocr returns its corrected image and the page-to-image matrix (`upright`), so tables are detected on
      rotated and deskewed pages.
- [ ] `readDocument(image, models)`: OCR, tables, placement and Markdown in one call.
- [ ] Known gaps: tables with no lines and no shaded header; faint grey rules; white rules on a dark header; a totals
      box touching the item table; wrapped descriptions read as extra rows.

## License

Apache-2.0.
