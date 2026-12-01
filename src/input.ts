// Turning a caller's image and OCR lines into the shapes the detector takes.

import type { Gray, TextLayer, TextLine } from "./types.js";

/** Greyscale from RGB (3 bytes per pixel): 0.299 R + 0.587 G + 0.114 B, truncated. */
export function grayFromRgb(rgb: { data: Uint8Array; width: number; height: number }): Gray {
  const g = new Uint8Array(rgb.width * rgb.height);
  for (let i = 0, p = 0; i < g.length; i++, p += 3) g[i] = (299 * rgb.data[p] + 587 * rgb.data[p + 1] + 114 * rgb.data[p + 2]) / 1000;
  return { data: g, width: rgb.width, height: rgb.height };
}

/** The text layer for some lines: the line height is the median line box height (30 px when there are no lines). */
export function textLayer(lines: TextLine[]): TextLayer {
  const hs = lines.map((l) => l.box[3] - l.box[1]).sort((a, b) => a - b);
  return { lines, lineHeight: hs[Math.floor(hs.length / 2)] || 30 };
}
