// Put the OCR's words into table cells and lay the page out as blocks in reading order.
//
// A word goes to the cell holding its centre (a word straddling a column border goes where most of it is; one that
// falls between cells goes to the nearest cell). Words in no table stay running text, in the OCR's line order. Inside
// a cell, words read by OCR line, then left to right. Blocks are sorted top to bottom.

import type { Block, Box, Table, TextLayer, TextWord } from "./types.js";

const cx = (b: Box) => (b[0] + b[2]) / 2, cy = (b: Box) => (b[1] + b[3]) / 2;
const inside = (x: number, y: number, b: Box) => x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3];

export function place(text: TextLayer, tables: Table[]): Block[] {
  const filled = tables.map((t) => t.cells.map(() => [] as { w: TextWord; li: number }[]));
  const blocks: Block[] = [];
  text.lines.forEach((line, li) => {
    const rest: TextWord[] = [];
    for (const w of line.words) {
      let hit: [number, number] | null = null;
      for (let ti = 0; ti < tables.length && !hit; ti++) {
        if (!inside(cx(w.box), cy(w.box), tables[ti].box)) continue;
        const ci = tables[ti].cells.findIndex((c) => inside(cx(w.box), cy(w.box), c.box));
        if (ci >= 0) hit = [ti, ci];
        else {
          let best = -1, bd = Infinity;
          tables[ti].cells.forEach((c, k) => {
            const d = Math.hypot(cx(c.box) - cx(w.box), cy(c.box) - cy(w.box));
            if (d < bd) { bd = d; best = k; }
          });
          if (best >= 0) hit = [ti, best];
        }
      }
      if (hit) filled[hit[0]][hit[1]].push({ w, li });
      else rest.push(w);
    }
    if (rest.length) blocks.push({ kind: "text", top: rest[0].box[1], text: rest.map((w) => w.text).join(" ") });
  });
  tables.forEach((table, ti) => blocks.push({
    kind: "table", top: table.box[1], table,
    cells: filled[ti].map((ws) => ws.sort((a, b) => a.li - b.li || a.w.box[0] - b.w.box[0]).map((x) => x.w.text).join(" ")),
  }));
  return blocks.sort((a, b) => a.top - b.top);
}
