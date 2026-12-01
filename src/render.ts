// Blocks as Markdown, with tables as HTML so spans survive.

import type { Block } from "./types.js";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function toMarkdown(blocks: Block[]): string {
  return blocks.map((b) => (b.kind === "text" ? esc(b.text) : html(b))).join("\n\n") + "\n";
}

function html({ table: t, cells: text }: Extract<Block, { kind: "table" }>): string {
  const at = new Map<string, number>(), covered = new Set<string>();
  t.cells.forEach((c, k) => {
    at.set(`${c.r},${c.c}`, k);
    for (let r = c.r; r < c.r + c.rs; r++) for (let q = c.c; q < c.c + c.cs; q++) covered.add(`${r},${q}`);
  });
  const rows: string[] = [];
  for (let r = 0; r < t.rows; r++) {
    let tr = "";
    for (let q = 0; q < t.cols; q++) {
      const k = at.get(`${r},${q}`);
      if (k === undefined) { if (!covered.has(`${r},${q}`)) tr += "<td></td>"; continue; }
      const c = t.cells[k];
      const span = (c.rs > 1 ? ` rowspan="${c.rs}"` : "") + (c.cs > 1 ? ` colspan="${c.cs}"` : "");
      tr += `<td${span}>${esc(text[k])}</td>`;
    }
    rows.push(`<tr>${tr}</tr>`);
  }
  return `<table>${rows.join("")}</table>`;
}
