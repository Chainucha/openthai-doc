import { describe, expect, it } from "vitest";
import { grayFromBgr, grayFromRgb, readDocument, type OcrPage } from "./index.js";

// The upright page: a 3 x 4 ruled grid, BGR, 1000 x 600, with one word per cell.
const W = 1000, H = 600;
const xs = [100, 250, 400, 550, 700], ys = [100, 180, 260, 340];
const bgr = new Uint8Array(W * H * 3).fill(255);
const ink = (x0: number, y0: number, x1: number, y1: number) => { for (let y = y0; y < y1; y++) bgr.fill(0, (y * W + x0) * 3, (y * W + x1) * 3); };
for (const y of ys) ink(xs[0], y, xs[4] + 2, y + 2);
for (const x of xs) ink(x, ys[0], x + 2, ys[3] + 2);
const cells = ys.slice(0, 3).flatMap((y, r) => xs.slice(0, 4).map((x, c) => ({ text: `r${r}c${c}`, x: x + 20, y: y + 28 })));
const quad = (x: number, y: number, w: number, h: number) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]] as [number, number][];

/** The OCR's view: lines in the coordinates of the page as given, which is the upright page turned by `fromUpright`. */
function ocrPage(fromUpright: (p: [number, number]) => [number, number], toUpright: number[]): OcrPage {
  return {
    lines: cells.map(({ text, x, y }) => {
      const q = quad(x, y, 60, 24).map(fromUpright);
      return { text, box: q, words: [{ text, box: q }] };
    }),
    toUpright,
    upright: { data: bgr, width: W, height: H, channels: 3 },
  };
}

describe("readDocument", () => {
  const straight = readDocument(ocrPage((p) => p, [1, 0, 0, 0, 1, 0, 0, 0, 1]));

  it("finds the table and fills its cells on a page read as given", () => {
    expect(straight.tables.map((t) => [t.rows, t.cols])).toEqual([[3, 4]]);
    expect(straight.markdown).toContain("<tr><td>r1c0</td><td>r1c1</td><td>r1c2</td><td>r1c3</td></tr>");
  });

  it("gives the same page when the OCR read it turned 90 degrees", () => {
    // page as given = upright turned clockwise: (u, v) -> (H - 1 - v, u); back: (x, y) -> (y, H - 1 - x)
    const turned = readDocument(ocrPage(([u, v]) => [H - 1 - v, u], [0, 1, 0, -1, 0, H - 1, 0, 0, 1]));
    expect(turned.markdown).toBe(straight.markdown);
  });
});

describe("grey from 3-channel pixels", () => {
  it("weights the channels by their colour, whatever the byte order", () => {
    const px = { data: new Uint8Array([200, 100, 50]), width: 1, height: 1 };
    expect(grayFromRgb(px).data[0]).toBe(Math.trunc(0.299 * 200 + 0.587 * 100 + 0.114 * 50));
    expect(grayFromBgr(px).data[0]).toBe(Math.trunc(0.299 * 50 + 0.587 * 100 + 0.114 * 200));
  });
});
