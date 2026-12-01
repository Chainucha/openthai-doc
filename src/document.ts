// A page read by the OCR, as blocks and Markdown. Tables are found on the upright image the OCR read (turned and
// deskewed), so a sideways or skewed page gives the same tables as a straight one.

import { grayFromBgr, textLayer } from "./input.js";
import { place } from "./place.js";
import { toMarkdown } from "./render.js";
import { type TableOptions, detectTables } from "./tables.js";
import type { Block, Box, Gray, Table, TextLayer } from "./types.js";

type Quad = readonly (readonly [number, number])[];

/**
 * What readDocument needs from the OCR: lines and words as polygons in the page's coordinates, the 3x3 matrix to the
 * upright image, and that image (BGR, or grey with 1 channel). openthai-line-ocr's
 * `readPage(image, models, { keepImage: true })` returns exactly this.
 */
export type OcrPage = {
  lines: readonly { text: string; box: Quad; words: readonly { text: string; box: Quad }[] }[];
  toUpright: readonly number[];
  upright: { data: Uint8Array; width: number; height: number; channels: 1 | 3 };
};

/** The page in reading order. Boxes in `text`, `tables` and `blocks` are in the upright image's pixels. */
export type Document = { blocks: Block[]; markdown: string; tables: Table[]; text: TextLayer };

export function readDocument(page: OcrPage, opts: TableOptions = {}): Document {
  const m = page.toUpright;
  const box = (q: Quad): Box => {
    const pts = q.map(([x, y]) => [m[0] * x + m[1] * y + m[2], m[3] * x + m[4] * y + m[5]]);
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  };
  const text = textLayer(page.lines.map((l) => ({
    text: l.text, box: box(l.box), words: l.words.map((w) => ({ text: w.text, box: box(w.box) })),
  })));
  const { upright: img } = page;
  const gray: Gray = img.channels === 3 ? grayFromBgr(img) : { data: img.data, width: img.width, height: img.height };
  const tables = detectTables(gray, text, opts);
  const blocks = place(text, tables);
  return { blocks, markdown: toMarkdown(blocks), tables, text };
}
