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

  // item grid: header and one item row, columns at 100 / 300 / 500 / 700
  const items = (g: ReturnType<typeof page>) => {
    for (const y of [100, 180, 260]) g.rect(100, y, 702, y + 2, 0);
    for (const x of [100, 300, 500, 700]) g.rect(x, 100, x + 2, 262, 0);
  };
  const itemWords = [word("No", 120, 128), word("Item", 320, 128), word("Amount", 520, 128),
    word("1", 120, 208), word("Paper", 320, 208), word("100", 520, 208)];

  it("cuts off label-value boxes sitting on the item table", () => {
    const g = page();
    items(g);
    // two boxes side by side above the table, sharing its top line: inner lines at 390 and 410
    g.rect(100, 20, 392, 22, 0); g.rect(410, 20, 702, 22, 0);
    for (const x of [100, 390, 410, 700]) g.rect(x, 20, x + 2, 102, 0);
    const text = textLayer([...itemWords, word("Name", 120, 28), word("Acme", 120, 68), word("Date", 430, 28), word("1/12", 430, 68)]);
    expect(detectTables(g, text).map((t) => [t.rows, t.cols])).toEqual([[2, 3]]);
  });

  it("keeps a totals box under the right-hand columns in the table", () => {
    const g = page();
    items(g);
    for (const y of [320, 380]) g.rect(300, y, 702, y + 2, 0);
    for (const x of [300, 500, 700]) g.rect(x, 260, x + 2, 382, 0);
    const text = textLayer([...itemWords, word("Total", 320, 280), word("100", 520, 280), word("VAT", 320, 340), word("7", 520, 340)]);
    const [t, ...rest] = detectTables(g, text);
    expect([t.rows, t.cols, rest.length]).toEqual([4, 3, 0]);
    expect(toMarkdown(place(text, [t]))).toContain("<td>VAT</td><td>7</td>");
  });

  it("keeps a total row that starts at the table's left edge", () => {
    const g = page();
    items(g);
    g.rect(100, 320, 502, 322, 0);
    for (const x of [100, 500]) g.rect(x, 260, x + 2, 322, 0);
    const text = textLayer([...itemWords, word("Total", 120, 280), word("100", 520, 280)]);
    expect(detectTables(g, text).map((t) => [t.rows, t.cols])).toEqual([[3, 3]]);
  });

  it("splits summary lines written under the item, after a blank gap, into their own rows", () => {
    const g = page();
    for (const y of [100, 140, 400]) g.rect(100, y, 702, y + 2, 0);
    for (const x of [100, 300, 500, 700]) g.rect(x, 100, x + 2, 402, 0);
    const text = textLayer([word("No", 120, 108), word("Item", 320, 108), word("Amount", 520, 108),
      word("1", 120, 150), word("Service", 320, 150), word("100", 520, 150),
      word("Subtotal", 320, 330), word("100", 520, 330), word("Tax", 320, 362), word("7", 520, 362)]);
    const [t] = detectTables(g, text);
    expect(t.rows).toBe(4);
    expect(toMarkdown(place(text, [t]))).toContain("<tr><td></td><td>Tax</td><td>7</td></tr>");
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

  it("keeps a long description and its wrapped second line in the description cell", () => {
    const wrap = textLayer([word("No", 120, 108), word("Description", 300, 108), word("Amount", 650, 108),
      word("1", 120, 160), sentence("Long description text here", 300, 160), word("100", 650, 160),
      word("continued", 300, 186)]);
    const [t] = detectTables(g, wrap);
    expect(t.rows).toBe(2);
    expect(toMarkdown(place(wrap, [t]))).toContain("<tr><td>1</td><td>Long description text here continued</td><td>100</td></tr>");
  });

  it("needs at least three separate labels", () => {
    const two = textLayer([word("No", 120, 108), word("Amount", 650, 108), word("1", 120, 160), word("100", 650, 160)]);
    expect(detectTables(g, two)).toEqual([]);
  });
});
