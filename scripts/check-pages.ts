// End-to-end check with the real OCR: each page is read as given, turned 90, 180 and 270 degrees, and skewed +4 and
// -3 degrees, through openthai-line-ocr's readPage and then readDocument. A turned or skewed page should give the
// same tables as the straight one. With --expect=<dir>, the straight page's Markdown must also equal <dir>/<stem>.md
// (the bench output for the same page).
//
// openthai-line-ocr is not a dependency of this repo: pass the folder of a checkout (with node_modules installed).
// Pages stay where they are; nothing is copied in here.
//
// With --save=<dir>, each variant's upright image and its OCR lines (in upright pixels) are written to <dir> as
// <stem>~<variant>.png and .json, the cache format scripts/bench.ts reads, so the variants can be re-scored without
// the OCR.
//
// With --straight, only the page as given is read (saved as <stem>.png/.json, no variant suffix).
//
// Usage: npm run check-pages -- <openthai-line-ocr dir> <model dir> [--expect=<dir>] [--save=<dir>] [--straight] <page.png ...>

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { basename, extname, join } from "node:path";
import { pathToFileURL } from "node:url";
import sharp from "sharp";
import { type OcrPage, readDocument } from "../src/index.js";

const args = process.argv.slice(2);
const expect = args.find((a) => a.startsWith("--expect="))?.slice(9);
const save = args.find((a) => a.startsWith("--save="))?.slice(7);
if (save) mkdirSync(save, { recursive: true });
const straight = args.includes("--straight");
const [ocrDir, modelDir, ...pages] = args.filter((a) => !a.startsWith("--"));
if (!ocrDir || !modelDir || !pages.length) throw new Error("usage: npm run check-pages -- <openthai-line-ocr dir> <model dir> [--expect=<dir>] <page.png ...>");

const ocr = await import(pathToFileURL(join(ocrDir, "src/index.ts")).href);
const ort = await import(pathToFileURL(createRequire(join(ocrDir, "package.json")).resolve("onnxruntime-web/wasm")).href);
ort.env.wasm.numThreads = 1;
const file = (n: string) => new Uint8Array(readFileSync(join(modelDir, n)));
const models = await ocr.loadModels(ort, {
  det: file("det.onnx"), rec: file("rec.onnx"), rec2: file("rec2.onnx"), dict: readFileSync(join(modelDir, "rec_dict.txt"), "utf8"),
});

type Image = ReturnType<typeof sharp>;
const variants: [string, (s: Image) => Image][] = [
  ["as given", (s) => s], ["turned 90", (s) => s.rotate(90)], ["turned 180", (s) => s.rotate(180)],
  ["turned 270", (s) => s.rotate(270)], ["skew +4", (s) => s.rotate(4, { background: "#ffffff" })],
  ["skew -3", (s) => s.rotate(-3, { background: "#ffffff" })],
];
let same = 0, total = 0, expectFail = 0;
for (const p of pages) {
  const stem = basename(p, extname(p));
  console.log(stem);
  let ref = "";
  for (const [name, turn] of straight ? variants.slice(0, 1) : variants) {
    const png = await turn(sharp(p).removeAlpha()).png().toBuffer();
    const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const page: OcrPage & { rotation: number } = await ocr.readPage(
      { data: new Uint8Array(data.buffer, data.byteOffset, data.length), width: info.width, height: info.height }, models, { keepImage: true });
    const doc = readDocument(page);
    if (save) {
      const { data: bgr, width, height } = page.upright, rgb = Buffer.alloc(bgr.length);
      for (let i = 0; i < bgr.length; i += 3) { rgb[i] = bgr[i + 2]; rgb[i + 1] = bgr[i + 1]; rgb[i + 2] = bgr[i]; }
      const out = join(save, straight ? stem : `${stem}~${name.replace(/^as given$/, "r0").replace(/^turned /, "r").replace(/ /g, "")}`);
      await sharp(rgb, { raw: { width, height, channels: 3 } }).png().toFile(`${out}.png`);
      writeFileSync(`${out}.json`, JSON.stringify({ page: `${out}.png`, width, height,
        lines: doc.text.lines.map((l) => ({ text: l.text, bbox: l.box, words: l.words.map((w) => ({ text: w.text, bbox: w.box })) })) }));
    }
    const shapes = doc.tables.map((t) => `${t.rows}x${t.cols}`).join(" ") || "none";
    let note = "";
    if (name === "as given") {
      ref = shapes;
      if (expect) {
        const ok = readFileSync(join(expect, `${stem}.md`), "utf8") === doc.markdown;
        if (!ok) expectFail++;
        note = ok ? "  Markdown = bench" : "  Markdown DIFFERS from bench";
      }
    } else {
      total++;
      if (shapes === ref) same++; else note = "  DIFFERENT";
    }
    console.log(`  ${name.padEnd(10)} turned back ${String(page.rotation).padStart(3)}  tables ${shapes}${note}`);
  }
}
console.log(`\nturned or skewed pages with the straight page's tables: ${same} of ${total}`);
if (expect) console.log(`straight pages whose Markdown differs from the bench: ${expectFail} of ${pages.length}`);
