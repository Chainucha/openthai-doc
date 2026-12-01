import { describe, expect, it } from "vitest";
import { detectTables, place, textLayer, toMarkdown } from "./index.js";
import type { Box, Gray, TextLine } from "./types.js";

// Synthetic pages: a white canvas with drawn rules and fills, and hand-placed word boxes standing in for OCR.
function page(w = 1000, h = 600): Gray & { rect: (x0: number, y0: number, x1: number, y1: number, v: number) => void } {
  const data = new Uint8Array(w * h).fill(255);
  const rect = (x0: number, y0: number, x1: number, y1: number, v: number) => {
    for (let y = y0; y < y1; y++) data.fill(v, y * w + x0, y * w + x1);
  };
  return { data, width: w, height: h, rect };
}
const word = (text: string, x: number, y: number): TextLine => {
  const box: Box = [x, y, x + 12 * text.length, y + 24];
  return { text, box, words: [{ text, box }] };
};
/** A line of several words, 6 px apart, as OCR splits running text. */
const sentence = (text: string, x: number, y: number): TextLine => {
  const words = text.split(" ").map((t) => { const w = word(t, x, y).words[0]; x = w.box[2] + 6; return w; });
  return { text, box: [words[0].box[0], y, words.at(-1)!.box[2], y + 24], words };
};

describe("ruled tables", () => {
  // 3 rows x 4 columns, cells 150 x 80, 2 px black rules
  const xs = [100, 250, 400, 550, 700], ys = [100, 180, 260, 340];
  const grid = (skip?: { x: number; row: number }) => {
    const g = page();
    for (const y of ys) g.rect(xs[0], y, xs[4] + 2, y + 2, 0);
    for (const x of xs) for (let r = 0; r < 3; r++) {
      if (skip && skip.x === x && skip.row === r) continue;
      g.rect(x, ys[r], x + 2, ys[r + 1] + 2, 0);
    }
    return g;
  };
  const words = ys.slice(0, 3).flatMap((y, r) => xs.slice(0, 4).map((x, c) => word(`r${r}c${c}`, x + 20, y + 28)));

  it("finds the grid and puts each word in its cell", () => {
    const text = textLayer(words);
    const tables = detectTables(grid(), text);
    expect(tables.map((t) => [t.rows, t.cols])).toEqual([[3, 4]]);
    expect(toMarkdown(place(text, tables))).toBe(
      "<table>" + [0, 1, 2].map((r) => "<tr>" + [0, 1, 2, 3].map((c) => `<td>r${r}c${c}</td>`).join("") + "</tr>").join("") + "</table>\n");
  });

  it("merges two cells where the border between them is missing", () => {
    const text = textLayer(words);
    const [t] = detectTables(grid({ x: 250, row: 0 }), text);
    expect(t.cells.find((c) => c.r === 0 && c.c === 0)).toMatchObject({ rs: 1, cs: 2 });
    expect(t.cells).toHaveLength(11);
  });

  it("ignores a framed box with no inner lines", () => {
    const g = page();
    g.rect(100, 100, 702, 102, 0); g.rect(100, 340, 702, 342, 0);
    g.rect(100, 100, 102, 342, 0); g.rect(700, 100, 702, 342, 0);
    expect(detectTables(g, textLayer([word("note", 120, 200)]))).toEqual([]);
  });

  it("splits a row holding several numbered items only with the list option", () => {
    const g = page();
    for (const y of [100, 180, 340]) g.rect(100, y, 702, y + 2, 0);
    for (const x of [100, 400, 700]) g.rect(x, 100, x + 2, 342, 0);
    const lines = [word("Item", 120, 128), word("Detail", 420, 128),
      word("1.", 120, 200), word("first", 420, 200), word("2.", 120, 260), word("second", 420, 260)];
    const text = textLayer(lines);
    expect(detectTables(g, text)[0].rows).toBe(2);
    expect(detectTables(g, text, { list: true })[0].rows).toBe(3);
  });
});

describe("header-band tables", () => {
  // a light grey band holding three labels, then item lines below with no rules at all
  const g = page();
  g.rect(100, 100, 800, 140, 220);
  const lines = [
    word("No", 120, 108), word("Description", 300, 108), word("Amount", 650, 108),
    word("1", 120, 160), word("Paper", 300, 160), word("100", 650, 160),
    word("2", 120, 200), word("Toner", 300, 200), word("250", 650, 200),
    sentence("Remark: deliver by Friday", 120, 240),
  ];
  const text = textLayer(lines);

  it("takes columns from the header labels and one row per text line", () => {
    const tables = detectTables(g, text);
    expect(tables.map((t) => [t.rows, t.cols])).toEqual([[4, 3]]);
  });

  it("makes a row with text only in the first column one cell across the table", () => {
    const md = toMarkdown(place(text, detectTables(g, text)));
    expect(md).toContain('<td colspan="3">Remark: deliver by Friday</td>');
    expect(md).toContain("<tr><td>2</td><td>Toner</td><td>250</td></tr>");
  });

  it("needs at least three separate labels", () => {
    const two = textLayer([word("No", 120, 108), word("Amount", 650, 108), word("1", 120, 160), word("100", 650, 160)]);
    expect(detectTables(g, two)).toEqual([]);
  });
});
