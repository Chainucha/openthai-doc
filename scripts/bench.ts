// Run the table detector over cached OCR pages and write <stem>.md and <stem>.tables.json per page, for scoring
// against typed truth outside this repo. Page images and OCR stay where they are; nothing is copied in here.
//
// Usage: npm run bench -- <cache dir> <out dir> [--list]
//   cache dir: one JSON per page, {page: <image path>, lines: [{text, bbox, words: [{text, bbox}]}]}

import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import sharp from "sharp";
import { type Box, detectTables, grayFromRgb, place, textLayer, toMarkdown } from "../src/index.js";

type CachedWord = { text: string; bbox: Box };
type CachedPage = { page: string; lines: { text: string; bbox: Box; words: CachedWord[] }[] };

const [cacheDir, outDir] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
if (!cacheDir || !outDir) throw new Error("usage: npm run bench -- <cache dir> <out dir> [--list]");
const list = process.argv.includes("--list");

mkdirSync(outDir, { recursive: true });
const ms: number[] = [];
for (const f of readdirSync(cacheDir).filter((f) => f.endsWith(".json")).sort()) {
  const cached: CachedPage = JSON.parse(readFileSync(join(cacheDir, f), "utf8"));
  const text = textLayer(cached.lines.map((l) => ({
    text: l.text, box: l.bbox, words: l.words.map((w) => ({ text: w.text, box: w.bbox })),
  })));
  const { data, info } = await sharp(cached.page).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const gray = grayFromRgb({ data: new Uint8Array(data.buffer, data.byteOffset, data.length), width: info.width, height: info.height });
  const t0 = performance.now();
  const tables = detectTables(gray, text, { list });
  ms.push(performance.now() - t0);
  const stem = basename(f, ".json");
  writeFileSync(join(outDir, `${stem}.md`), toMarkdown(place(text, tables)));
  writeFileSync(join(outDir, `${stem}.tables.json`), JSON.stringify(tables));
  console.log(`${stem}: ${tables.map((t) => `${t.rows}x${t.cols}`).join(" ") || "no tables"}, ${ms.at(-1)!.toFixed(0)} ms`);
}
const sorted = [...ms].sort((a, b) => a - b);
console.log(`${ms.length} pages, detection p50 ${sorted[Math.floor(sorted.length / 2)].toFixed(0)} ms`);
