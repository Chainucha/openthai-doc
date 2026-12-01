// Turning a caller's image and OCR lines into the shapes the detector takes.

import type { Gray, TextLayer, TextLine } from "./types.js";

type Pixels = { data: Uint8Array; width: number; height: number };

/** 0.299 R + 0.587 G + 0.114 B, truncated; `r` and `b` are the channel offsets within each 3-byte pixel. */
function gray3(img: Pixels, r: number, b: number): Gray {
  const g = new Uint8Array(img.width * img.height);
  for (let i = 0, p = 0; i < g.length; i++, p += 3) g[i] = (299 * img.data[p + r] + 587 * img.data[p + 1] + 114 * img.data[p + b]) / 1000;
  return { data: g, width: img.width, height: img.height };
}

/** Greyscale from RGB, 3 bytes per pixel. */
export const grayFromRgb = (rgb: Pixels): Gray => gray3(rgb, 0, 2);

/** Greyscale from BGR, 3 bytes per pixel (OpenCV's order, and openthai-line-ocr's `upright` image). */
export const grayFromBgr = (bgr: Pixels): Gray => gray3(bgr, 2, 0);

/** The text layer for some lines: the line height is the median line box height (30 px when there are no lines). */
export function textLayer(lines: TextLine[]): TextLayer {
  const hs = lines.map((l) => l.box[3] - l.box[1]).sort((a, b) => a - b);
  return { lines, lineHeight: hs[Math.floor(hs.length / 2)] || 30 };
}
