// Rule-based tables, no trained model: ruling lines from the page image plus the OCR's word boxes.
//
// 1. Ruling lines. A pixel is on a horizontal line when it is darker by T than the pixels D above and below it (a
//    vertical line: left and right). Local contrast finds grey rules on white, black borders on dark header fills
//    and borders on coloured fills alike, and skips the fills themselves. Runs of such pixels at least L long, with
//    gaps up to G (a crossing line), are segments.
// 2. Ruled tables. Segments that touch form groups; a group with >= 2 horizontal and >= 2 vertical segments is a
//    table. Grid lines come from the segment positions; between two neighbouring grid slots there is a border when
//    a segment covers most of that edge, and slots with no border between them merge into one cell (spans).
//    Tables stacked close together stay apart because their lines don't touch; boxes that do touch (label-value boxes
//    on top of the item table, a totals box under it) are cut apart where the column lines change. A row with a wide
//    blank band inside is cut there, and the numbered lines below it (summary lines) become rows of their own.
// 3. Header-band tables (no vertical rules, e.g. invoices): a light filled band one to three text lines high holding
//    at least 3 separate labels. Columns are split between labels where the fewest body words cross; rows are the
//    text lines below, grouped by horizontal rules when there are any, ending at a gap over 2.5 line heights. With no
//    rules, a line set tight under an item row with text in one column only joins that row (a wrapped description).
//    A row with text only in the first column is one cell across the table (a section or note row).
// Optional (`list`): a ruled row whose first column holds several lines each starting with an item number
// ("1.", "1.1", "2") is split into one row per item.

import type { Box, Cell, Gray, Table, TextLayer, TextWord } from "./types.js";

export type TableOptions = {
  list?: boolean;
  /**
   * How much darker than the pixels D away on both sides a line pixel must be (0-255). Default 12, provisional: it
   * finds rules as faint as grey 225 on white. On the 32 bench pages everything was right only between 12 and 15
   * (over 15 faint rules are missed, at 10 a spurious border appears), so it needs calibrating on more pages.
   */
  contrast?: number;
  /** Also find tables from text alignment alone (no rules, no shaded header). Default true. */
  aligned?: boolean;
};

const D = 4, G = 4;

interface Seg { pos: number; a: number; b: number } // horizontal: pos = y, a..b = x; vertical: pos = x, a..b = y

/** Line segments in one direction. horizontal: scan rows, contrast against pixels above/below. */
function segments(g: Uint8Array, w: number, h: number, horizontal: boolean, minLen: number, T: number): { long: Seg[]; short: Seg[] } {
  const [outer, inner] = horizontal ? [h, w] : [w, h];
  const at = (o: number, i: number) => (horizontal ? g[o * w + i] : g[i * w + o]);
  const runs: Seg[] = [];
  for (let o = D; o < outer - D; o++) {
    let start = -1, last = -1;
    for (let i = 0; i <= inner; i++) {
      const on = i < inner && at(o, i) + T < Math.min(at(o - D, i), at(o + D, i));
      if (on) { if (start < 0) start = i; last = i; }
      else if (start >= 0 && i - last > G) {
        if (last - start + 1 >= 8) runs.push({ pos: o, a: start, b: last });
        start = -1;
      }
    }
  }
  // stack runs on neighbouring rows (a line 1-4 px thick) into one segment; long and short runs separately, so text
  // strokes never thicken or stretch a line
  const stack = (rs: Seg[]) => {
    const segs: (Seg & { end: number; n: number; sum: number })[] = [];
    for (const r of rs) {
      const s = segs.find((s) => r.pos - s.end <= 2 && r.a <= s.b && r.b >= s.a);
      if (s) { s.a = Math.min(s.a, r.a); s.b = Math.max(s.b, r.b); s.end = r.pos; s.n++; s.sum += r.pos; }
      else segs.push({ ...r, end: r.pos, n: 1, sum: r.pos });
    }
    return segs.map((s) => ({ pos: s.sum / s.n, a: s.a, b: s.b }));
  };
  const out = stack(runs.filter((r) => r.b - r.a + 1 >= minLen));
  const short = stack(runs.filter((r) => r.b - r.a + 1 < minLen));
  // join collinear pieces split by a gap a little wider than G
  out.sort((p, q) => p.pos - q.pos || p.a - q.a);
  const long: Seg[] = [];
  for (const s of out) {
    const m = long.find((m) => Math.abs(m.pos - s.pos) <= 3 && s.a - m.b <= 8 && s.b >= m.a - 8);
    if (m) { m.a = Math.min(m.a, s.a); m.b = Math.max(m.b, s.b); } else long.push({ ...s });
  }
  // short pieces never make a line; they only count toward a border along an existing grid line (a line crossed by
  // a pen mark or a highlight breaks into pieces too short to count on their own)
  return { long, short };
}

function cluster(vals: number[], tol: number): number[] {
  const s = [...vals].sort((a, b) => a - b), out: number[][] = [];
  for (const v of s) {
    const last = out[out.length - 1];
    if (last && v - last[last.length - 1] <= tol) last.push(v); else out.push([v]);
  }
  return out.map((c) => c.reduce((a, b) => a + b, 0) / c.length);
}

/** Share of [a, b] covered by segments lying at pos (within tol). */
function coverage(segs: Seg[], pos: number, a: number, b: number, tol: number): number {
  const iv = segs.filter((s) => Math.abs(s.pos - pos) <= tol && s.b > a && s.a < b)
    .map((s) => [Math.max(a, s.a), Math.min(b, s.b)]).sort((p, q) => p[0] - q[0]);
  let covered = 0, cur = a;
  for (const [x0, x1] of iv) { if (x1 > cur) { covered += x1 - Math.max(cur, x0); cur = x1; } }
  return covered / Math.max(1, b - a);
}

function ruledTables(H: Seg[], V: Seg[], lineH: number, words: TextWord[], Hs: Seg[], Vs: Seg[], list: boolean): Table[] {
  // groups of touching segments
  const all = [...H.map((s) => ({ s, h: true })), ...V.map((s) => ({ s, h: false }))];
  const parent = all.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (let i = 0; i < all.length; i++) for (let j = 0; j < all.length; j++) {
    if (!all[i].h || all[j].h) continue;
    const hs = all[i].s, vs = all[j].s;
    if (vs.pos >= hs.a - 6 && vs.pos <= hs.b + 6 && hs.pos >= vs.a - 6 && hs.pos <= vs.b + 6) parent[find(i)] = find(j);
  }
  const groups = new Map<number, { H: Seg[]; V: Seg[] }>();
  all.forEach((e, i) => {
    const g = groups.get(find(i)) ?? { H: [], V: [] };
    (e.h ? g.H : g.V).push(e.s); groups.set(find(i), g);
  });
  const tables: Table[] = [];
  const build = (g: { H: Seg[]; V: Seg[] }, split: boolean): void => {
    if (g.H.length < 2 || g.V.length < 2) return;
    // edges: the outermost ruling lines; the line ends only where the table is open on that side (lines run on more
    // than a line height past the outermost crossing line), so a line stretched by nearby text doesn't grow the table
    const edge = (ends: number, outer: number, sign: number) => (sign * (ends - outer) > lineH ? ends : outer);
    const x0 = edge(Math.min(...g.H.map((s) => s.a)), Math.min(...g.V.map((s) => s.pos)), -1);
    const x1 = edge(Math.max(...g.H.map((s) => s.b)), Math.max(...g.V.map((s) => s.pos)), 1);
    const y0 = edge(Math.min(...g.V.map((s) => s.a)), Math.min(...g.H.map((s) => s.pos)), -1);
    const y1 = edge(Math.max(...g.V.map((s) => s.b)), Math.max(...g.H.map((s) => s.pos)), 1);
    if (y1 - y0 < 1.5 * lineH || x1 - x0 < 4 * lineH) return;
    let xs = cluster([x0, x1, ...g.V.map((s) => s.pos)], 10), ys = cluster([y0, y1, ...g.H.map((s) => s.pos)], 10);
    // a segment counts as a grid line only if it spans at least one whole slot (drops underlines, strike-throughs)
    const spansSlot = (s: Seg, lines: number[]) => lines.some((l, k) => k + 1 < lines.length && s.a <= l + 8 && s.b >= lines[k + 1] - 8);
    const gH = g.H.filter((s) => spansSlot(s, xs)), gV = g.V.filter((s) => spansSlot(s, ys));
    xs = cluster([x0, x1, ...gV.map((s) => s.pos)], 10); ys = cluster([y0, y1, ...gH.map((s) => s.pos)], 10);
    const R = ys.length - 1, C = xs.length - 1;
    if (R < 1 || C < 1) return;
    // merge slots that have no border between them; short pieces lying on a grid line count toward its border
    const cH = [...gH, ...Hs.filter((p) => ys.some((y) => Math.abs(p.pos - y) <= 3))];
    const cV = [...gV, ...Vs.filter((p) => xs.some((x) => Math.abs(p.pos - x) <= 3))];
    // boxes that touch share one group: label-value boxes sitting on the item table, a totals box hanging under it.
    // Cut between two rows when their inner column lines have none in common, or when the lower row's frame starts
    // right of the one above (a totals box under the right-hand columns; a total row that keeps the left edge and
    // drops a right column stays in the table). Each piece then gets a grid from its own lines.
    if (split) {
      const lines = (r: number) => xs.map((_, k) => k).filter((k) => coverage(cV, xs[k], ys[r], ys[r + 1], 6) >= 0.6);
      const cuts = [0];
      for (let r = 1; r < R; r++) {
        const a = lines(r - 1), b = lines(r);
        if (a.length < 2 || b.length < 2) continue;
        const ia = a.slice(1, -1), ib = b.slice(1, -1);
        const apart = ia.length > 0 && ib.length > 0 && !ia.some((k) => ib.includes(k));
        // the box stays open on the left down to the bottom of the group and the rule under its first row stops short
        // too; otherwise it is a border line broken up by skew or a scan
        const openLeft = xs[b[0]] - xs[a[0]] > lineH && coverage(cH, ys[r + 1], xs[a[0]], xs[b[0]], 6) < 0.6
          && Array.from({ length: R - r }, (_, i) => lines(r + i)).every((l) => !l.length || xs[l[0]] > xs[a[0]] + lineH);
        if (apart || openLeft) cuts.push(r);
      }
      if (cuts.length > 1) {
        cuts.push(R);
        for (let k = 0; k + 1 < cuts.length; k++) {
          const top = ys[cuts[k]], bot = ys[cuts[k + 1]];
          const V2 = g.V.map((s) => ({ pos: s.pos, a: Math.max(s.a, top), b: Math.min(s.b, bot) })).filter((s) => s.b - s.a >= 8);
          if (!V2.length) continue;
          const l = Math.min(...V2.map((s) => s.pos)) - 6, r = Math.max(...V2.map((s) => s.pos)) + 6;
          const H2 = g.H.filter((s) => s.pos >= top - 6 && s.pos <= bot + 6 && s.b > l && s.a < r)
            .map((s) => ({ pos: s.pos, a: Math.max(s.a, l), b: Math.min(s.b, r) }));
          build({ H: H2, V: V2 }, false);
        }
        return;
      }
    }
    const id = (r: number, c: number) => r * C + c, up = Array.from({ length: R * C }, (_, i) => i);
    const f = (i: number): number => (up[i] === i ? i : (up[i] = f(up[i])));
    for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
      if (c + 1 < C && coverage(cV, xs[c + 1], ys[r], ys[r + 1], 6) < 0.6) up[f(id(r, c))] = f(id(r, c + 1));
      if (r + 1 < R && coverage(cH, ys[r + 1], xs[c], xs[c + 1], 6) < 0.6) up[f(id(r, c))] = f(id(r + 1, c));
    }
    const cells = new Map<number, { r0: number; r1: number; c0: number; c1: number }>();
    for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
      const k = f(id(r, c)), e = cells.get(k);
      if (!e) cells.set(k, { r0: r, r1: r, c0: c, c1: c });
      else { e.r0 = Math.min(e.r0, r); e.r1 = Math.max(e.r1, r); e.c0 = Math.min(e.c0, c); e.c1 = Math.max(e.c1, c); }
    }
    if (cells.size < 2) return; // a framed box, not a table
    // a table has at least two rows (a single ruled row is a signature or stamp box) and text in at least two cells
    // (an empty ruled grid is a form or a drawing)
    if (R < 2) return;
    const boxes = [...cells.values()].map((e): Box => [xs[e.c0], ys[e.r0], xs[e.c1 + 1], ys[e.r1 + 1]]);
    if (boxes.filter((b) => words.some((w) => inBox(w.box, b))).length < 2) return;
    let t: Table = {
      box: [x0, y0, x1, y1], rows: R, cols: C,
      cells: [...cells.values()].map((e) => ({ r: e.r0, c: e.c0, rs: e.r1 - e.r0 + 1, cs: e.c1 - e.c0 + 1,
        box: [xs[e.c0], ys[e.r0], xs[e.c1 + 1], ys[e.r1 + 1]] as Box })),
    };
    t = splitSummaryRows(t, words, lineH);
    if (list) t = splitListRows(t, words, lineH);
    tables.push(t);
  };
  for (const g of groups.values()) build(g, true);
  return tables;
}

const ITEM = /^\d+(\.\d+)*\.?$/;

/** `list`: split a grid row where its first-column cell holds several lines that each start with an item number. */
function splitListRows(t: Table, words: TextWord[], lineH: number): Table {
  return cutRows(t, (r) => {
    const first = t.cells.find((c) => c.r === r && c.c === 0 && c.rs === 1);
    if (!first) return [];
    // the first word of each visual line in the cell
    const lines = groupLines(words.filter((w) => inBox(w.box, first.box)), lineH);
    const starts = lines.filter((l) => ITEM.test(l[0].text) || /^\d+\.\S/.test(l[0].text)).map((l) => Math.min(...l.map((w) => w.box[1])));
    return starts.length >= 2 ? starts.slice(1).map((s) => s - 0.2 * lineH) : [];
  });
}

/**
 * Summary lines written inside the last item's ruled row ("Sub Total", "หัก ณ ที่จ่าย 3%" under the item, with no
 * rule between them): a row whose text has an empty band of at least 2.5 line heights is cut there, and below that
 * band every line holding a number starts its own row.
 */
function splitSummaryRows(t: Table, words: TextWord[], lineH: number): Table {
  return cutRows(t, (r, y0, y1) => {
    if (y1 - y0 < 3.5 * lineH) return [];
    const ws = words.filter((w) => inBox(w.box, [t.box[0], y0, t.box[2], y1]));
    const lines = groupLines(ws, lineH).map((l) => ({
      top: Math.min(...l.map((w) => w.box[1])), bot: Math.max(...l.map((w) => w.box[3])), num: l.some((w) => NUMERIC(w.text)) }));
    const k = lines.findIndex((l, i) => i > 0 && l.top - lines[i - 1].bot >= 2.5 * lineH);
    if (k < 0) return [];
    const cuts = [(lines[k - 1].bot + lines[k].top) / 2];
    for (let j = k + 1; j < lines.length; j++) if (lines[j].num) cuts.push(lines[j].top - 0.2 * lineH);
    return cuts;
  });
}

/** Cut grid rows at the y positions `cutsOf` gives for each row; single-row cells are cut, spanning cells stretch. */
function cutRows(t: Table, cutsOf: (r: number, y0: number, y1: number) => number[]): Table {
  const rowsOut: { y0: number; y1: number; from: number }[] = [];
  for (let r = 0; r < t.rows; r++) {
    const y0 = t.cells.find((c) => c.r === r)?.box[1] ?? 0, y1 = t.cells.find((c) => c.r + c.rs === r + 1)?.box[3] ?? y0;
    const bounds = [y0, ...cutsOf(r, y0, y1).filter((y) => y > y0 && y < y1), y1];
    for (let k = 0; k + 1 < bounds.length; k++) rowsOut.push({ y0: bounds[k], y1: bounds[k + 1], from: r });
  }
  if (rowsOut.length === t.rows) return t;
  // rebuild cells: a cell in a split row is cut into pieces when it is a single-row cell; spanning cells stretch
  const newIdx = (r: number) => rowsOut.findIndex((x) => x.from === r);
  const pieces = (r: number) => rowsOut.filter((x) => x.from === r).length;
  const cells: Cell[] = [];
  for (const c of t.cells) {
    const n = pieces(c.r);
    if (c.rs === 1 && n > 1) {
      rowsOut.filter((x) => x.from === c.r).forEach((x, k) =>
        cells.push({ r: newIdx(c.r) + k, c: c.c, rs: 1, cs: c.cs, box: [c.box[0], x.y0, c.box[2], x.y1] }));
    } else {
      let rs = 0; for (let r = c.r; r < c.r + c.rs; r++) rs += pieces(r);
      cells.push({ ...c, r: newIdx(c.r), rs });
    }
  }
  return { ...t, rows: rowsOut.length, cells };
}

const inBox = (b: Box, c: Box) => { const x = (b[0] + b[2]) / 2, y = (b[1] + b[3]) / 2; return x >= c[0] && x <= c[2] && y >= c[1] && y <= c[3]; };

/** Group words into visual lines by vertical overlap; each line sorted left to right. */
function groupLines(ws: TextWord[], lineH: number): TextWord[][] {
  const lines: TextWord[][] = [];
  for (const w of [...ws].sort((a, b) => a.box[1] - b.box[1])) {
    const cy = (w.box[1] + w.box[3]) / 2;
    const l = lines.find((l) => Math.abs((l[0].box[1] + l[0].box[3]) / 2 - cy) < 0.5 * lineH);
    if (l) l.push(w); else lines.push([w]);
  }
  return lines.map((l) => l.sort((a, b) => a.box[0] - b.box[0]));
}

/** Light filled bands (header rows of tables without vertical rules). */
function bands(g: Uint8Array, w: number, h: number, lineH: number): Box[] {
  const rows: { y: number; a: number; b: number }[] = [];
  for (let y = 0; y < h; y++) {
    let start = -1, last = -1, fill = 0;
    for (let x = 0; x <= w; x++) {
      const v = x < w ? g[y * w + x] : 255, on = v < 248;
      if (on) { if (start < 0) { start = x; fill = 0; } last = x; if (v >= 140) fill++; }
      else if (start >= 0 && x - last > 3) {
        if (last - start >= 0.3 * w && fill >= 0.7 * (last - start + 1)) rows.push({ y, a: start, b: last });
        start = -1;
      }
    }
  }
  const out: { a: number; b: number; y0: number; y1: number }[] = [];
  for (const r of rows) {
    const o = out.find((o) => r.y - o.y1 <= 1 && Math.abs(o.a - r.a) <= 8 && Math.abs(o.b - r.b) <= 8);
    if (o) o.y1 = r.y; else out.push({ a: r.a, b: r.b, y0: r.y, y1: r.y });
  }
  return out.filter((o) => o.y1 - o.y0 >= 0.8 * lineH && o.y1 - o.y0 <= 3.5 * lineH).map((o) => [o.a, o.y0, o.b, o.y1]);
}

function bandTables(bandBoxes: Box[], H: Seg[], words: TextWord[], lineH: number, taken: Box[]): Table[] {
  const overlaps = (a: Box, b: Box) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
  const tables: Table[] = [];
  for (const band of bandBoxes) {
    if (taken.some((t) => overlaps(t, band))) continue;
    const head = words.filter((w) => inBox(w.box, band)).sort((a, b) => a.box[0] - b.box[0]);
    // labels: header words merged when they overlap in x or sit closer than 0.3 line heights (a normal word gap is ~0.2)
    const labels: Box[] = [];
    for (const w of head) {
      const l = labels[labels.length - 1];
      if (l && w.box[0] - l[2] < 0.3 * lineH) { l[2] = Math.max(l[2], w.box[2]); l[1] = Math.min(l[1], w.box[1]); l[3] = Math.max(l[3], w.box[3]); }
      else labels.push([...w.box] as Box);
    }
    if (labels.length < 3) continue;
    // body: visual lines below the band inside its x range, until a gap over 2.5 line heights
    const below = words.filter((w) => w.box[1] >= band[3] - 2 && (w.box[0] + w.box[2]) / 2 >= band[0] && (w.box[0] + w.box[2]) / 2 <= band[2]
      && !taken.some((t) => inBox(w.box, t)));
    const lines = groupLines(below, lineH).sort((a, b) => a[0].box[1] - b[0].box[1]);
    const body: TextWord[][] = [];
    let prev = band[3];
    for (const l of lines) {
      const top = Math.min(...l.map((w) => w.box[1]));
      if (top - prev > 2.5 * lineH) break;
      body.push(l); prev = Math.max(...l.map((w) => w.box[3]));
    }
    if (!body.length) continue;
    const bottom = prev + 4;
    // columns: between two neighbouring labels, in the middle of the widest stretch the fewest body words cross (a
    // long description runs past the halfway point to the next label)
    const flat = body.flat();
    const xs = [band[0], ...labels.slice(1).map((l, k) => {
      const a = Math.round(labels[k][2]), b = Math.round(l[0]);
      if (b - a < 2) return (a + b) / 2;
      const n = Array.from({ length: b - a }, (_, i) => flat.filter((w) => w.box[0] <= a + i && w.box[2] > a + i).length);
      const min = Math.min(...n);
      let best = [a, a], run = -1;
      n.forEach((v, i) => {
        if (v !== min) { run = -1; return; }
        if (run < 0) run = i;
        if (i - run > best[1] - best[0]) best = [a + run, a + i];
      });
      return (best[0] + best[1]) / 2;
    }), band[2]];
    // rows: between horizontal rules spanning half the band, else one per visual line
    const rules = H.filter((s) => s.pos > band[3] + 2 && s.pos < bottom && s.b - s.a >= 0.5 * (band[2] - band[0])).map((s) => s.pos).sort((a, b) => a - b);
    const groups: TextWord[][] = [];
    if (rules.length) {
      const edges = [band[3], ...rules, bottom];
      for (let k = 0; k + 1 < edges.length; k++) {
        const ws = body.flat().filter((w) => { const cy = (w.box[1] + w.box[3]) / 2; return cy > edges[k] && cy <= edges[k + 1]; });
        if (ws.length) groups.push(ws);
      }
    } else {
      // no rules: one row per visual line, except a line set tight under an item row (less than half a line height
      // apart) with text in one column only, no numbers and no item number: the description wrapping onto a new line
      const colOf = (w: TextWord) => { const x = (w.box[0] + w.box[2]) / 2; let c = 0; while (c + 2 < xs.length && x > xs[c + 1]) c++; return c; };
      for (const l of body) {
        const last = groups[groups.length - 1];
        const top = Math.min(...l.map((w) => w.box[1]));
        if (last && top - Math.max(...last.map((w) => w.box[3])) < 0.5 * lineH && new Set(l.map(colOf)).size === 1
          && !l.some((w) => NUMERIC(w.text)) && !ITEM_START.test(l[0].text) && new Set(last.map(colOf)).size > 1) last.push(...l);
        else groups.push([...l]);
      }
    }
    const rowY = groups.map((ws, k) => [k === 0 ? band[3] : Math.min(...ws.map((w) => w.box[1])) - 2, 0]);
    rowY.forEach((y, k) => (y[1] = k + 1 < rowY.length ? rowY[k + 1][0] : bottom));
    const C = xs.length - 1, cells: Cell[] = [];
    for (let c = 0; c < C; c++) cells.push({ r: 0, c, rs: 1, cs: 1, box: [xs[c], band[1], xs[c + 1], band[3]] });
    groups.forEach((ws, k) => {
      const [y0, y1] = rowY[k];
      const colOf = (w: TextWord) => { const x = (w.box[0] + w.box[2]) / 2; let c = 0; while (c + 1 < C && x > xs[c + 1]) c++; return c; };
      const used = new Set(ws.map(colOf));
      // a line of running text from the first column (no gap wider than a line height) is one cell across the table
      const prose = groupLines(ws, lineH).every((l) => colOf(l[0]) === 0 &&
        l.every((w, i) => i === 0 || w.box[0] - l[i - 1].box[2] < lineH));
      if ((used.size === 1 && used.has(0)) || prose) cells.push({ r: k + 1, c: 0, rs: 1, cs: C, box: [xs[0], y0, xs[C], y1] });
      else for (let c = 0; c < C; c++) cells.push({ r: k + 1, c, rs: 1, cs: 1, box: [xs[c], y0, xs[c + 1], y1] });
    });
    const t: Table = { box: [band[0], band[1], band[2], bottom], rows: groups.length + 1, cols: C, cells };
    tables.push(t); taken.push(t.box);
  }
  return tables;
}

const NUMERIC = (s: string) => { const d = s.replace(/\D/g, "").length; return d > 0 && d >= 0.5 * s.replace(/\s/g, "").length; };
const ITEM_START = /^\(?\d+(\.\d+)*[.)]?$/;

/**
 * Tables with no rules and no shaded header, from alignment alone: a run of lines that leave at least two vertical
 * strips of whitespace ("rivers", at least half a line height wide) free in every line. The rivers' centres are the
 * column borders. The header is the run of lines without numbers just above the first line with numbers; a line
 * without numbers that spans three or more labels after the body has started begins a new candidate (a block of
 * label-value pairs above a table often lines up with it). A candidate needs at least two numeric body lines. In the
 * body, a line with words in a single column that doesn't start with an item number continues the row above (a
 * wrapped description).
 */
function alignedTables(words: TextWord[], lineH: number, taken: Box[], width: number): Table[] {
  const minGap = 0.5 * lineH, maxLead = 1.5 * lineH;
  const free = words.filter((w) => !taken.some((t) => inBox(w.box, t)));
  const lines = groupLines(free, lineH).map((ws) => ({
    ws, top: Math.min(...ws.map((w) => w.box[1])), bottom: Math.max(...ws.map((w) => w.box[3])),
    x0: Math.min(...ws.map((w) => w.box[0])), x1: Math.max(...ws.map((w) => w.box[2])),
  })).sort((a, b) => a.top - b.top);
  type Ln = (typeof lines)[number];
  const labels = (l: Ln) => {
    let n = 0, end = -Infinity;
    for (const w of l.ws) { if (w.box[0] - end >= minGap) n++; end = Math.max(end, w.box[2]); }
    return n;
  };
  const numeric = (l: Ln) => l.ws.some((w) => NUMERIC(w.text));
  /** Free strips at least minGap wide strictly inside [x0, x1] of a busy mask (1 = some line has a word there). */
  const strips = (busy: Uint8Array, x0: number, x1: number): [number, number][] => {
    const out: [number, number][] = [];
    for (let i = Math.max(0, Math.floor(x0)); i <= Math.min(width - 1, Math.ceil(x1));) {
      if (busy[i]) { i++; continue; }
      let j = i; while (j <= x1 && !busy[j]) j++;
      if (j - i >= minGap && i > x0 && j < x1) out.push([i, j]);
      i = j;
    }
    return out;
  };
  const mark = (busy: Uint8Array, l: Ln) => { for (const w of l.ws) busy.fill(1, Math.max(0, Math.floor(w.box[0])), Math.min(width, Math.ceil(w.box[2]) + 1)); };
  const rivers = (ls: Ln[]) => {
    const busy = new Uint8Array(width);
    for (const l of ls) mark(busy, l);
    return strips(busy, Math.min(...ls.map((l) => l.x0)), Math.max(...ls.map((l) => l.x1)));
  };
  const borders = (ls: Ln[]) => [Math.min(...ls.map((l) => l.x0)) - 2, ...rivers(ls).map(([a, b]) => (a + b) / 2), Math.max(...ls.map((l) => l.x1)) + 2];
  const column = (xs: number[], w: TextWord) => { const x = (w.box[0] + w.box[2]) / 2; let c = 0; while (c + 2 < xs.length && x > xs[c + 1]) c++; return c; };
  /**
   * A column header labels every column, and none of its labels ends in ":" (that is a label-value block: "Seller :",
   * "Date :"). Blocks of addresses and totals that happen to line up fail one or the other.
   */
  const isHeader = (head: Ln[], all: Ln[]) => {
    const xs = borders(all);
    if (xs.length < 4) return false;
    const ws = head.flatMap((l) => l.ws);
    return new Set(ws.map((w) => column(xs, w))).size === xs.length - 1 && !ws.some((w) => /:$/.test(w.text));
  };
  const tables: Table[] = [];
  for (let i = 0; i < lines.length;) {
    // grow a block of lines that keep at least two common rivers
    let k = i, x0 = lines[i].x0, x1 = lines[i].x1;
    const busy = new Uint8Array(width);
    mark(busy, lines[i]);
    while (k + 1 < lines.length && lines[k + 1].top - lines[k].bottom <= maxLead) {
      const next = busy.slice(), l = lines[k + 1];
      mark(next, l);
      if (strips(next, Math.min(x0, l.x0), Math.max(x1, l.x1)).length < 2) break;
      busy.set(next); x0 = Math.min(x0, l.x0); x1 = Math.max(x1, l.x1); k++;
    }
    // split it into header + body candidates; keep the first that holds
    let found: { lines: Ln[]; head: number } | null = null;
    for (let s = i; s <= k && !found;) {
      let e = s;
      while (e <= k && !numeric(lines[e])) e++;
      const head = e - s;
      let f = e;
      while (f <= k && (numeric(lines[f]) || labels(lines[f]) < 3)) f++;
      const body = lines.slice(e, f);
      if (head >= 1 && body.filter(numeric).length >= 2 && isHeader(lines.slice(s, e), lines.slice(s, f))) found = { lines: lines.slice(s, f), head };
      s = Math.max(f, s + 1);
    }
    if (!found) { i++; continue; }
    const ls = found.lines, xs = borders(ls), C = xs.length - 1;
    const colOf = (w: TextWord) => column(xs, w);
    // rows: the header lines together, then a new row at each body line with words in two or more columns or starting
    // with an item number; any other line continues the row above
    const starts = [ls[0].top - 2];
    ls.slice(found.head).forEach((l, n) => {
      const cols = new Set(l.ws.map(colOf));
      if (n === 0 || cols.size >= 2 || ITEM_START.test(l.ws[0].text)) starts.push(l.top - 2);
    });
    const bottom = ls[ls.length - 1].bottom + 4, cells: Cell[] = [];
    starts.forEach((y0, r) => {
      const y1 = r + 1 < starts.length ? starts[r + 1] : bottom;
      for (let c = 0; c < C; c++) cells.push({ r, c, rs: 1, cs: 1, box: [xs[c], y0, xs[c + 1], y1] });
    });
    const t: Table = { box: [xs[0], starts[0], xs[C], bottom], rows: starts.length, cols: C, cells };
    tables.push(t); taken.push(t.box);
    i = lines.indexOf(ls[ls.length - 1]) + 1;
  }
  return tables;
}

/**
 * Tables on a page, top to bottom: ruled tables first claim their area, then header-band tables, then tables found
 * from alignment alone fill the rest.
 */
export function detectTables(gray: Gray, text: TextLayer, opts: TableOptions = {}): Table[] {
  const { data: g, width: w, height: h } = gray, lineH = text.lineHeight;
  const T = opts.contrast ?? 12;
  const { long: H, short: Hs } = segments(g, w, h, true, Math.round(0.035 * w), T);
  const { long: V, short: Vs } = segments(g, w, h, false, Math.round(0.02 * h), T);
  const words = text.lines.flatMap((l) => l.words);
  const ruled = ruledTables(H, V, lineH, words, Hs, Vs, opts.list ?? false);
  const taken = ruled.map((t) => t.box);
  const banded = bandTables(bands(g, w, h, lineH), H, words, lineH, taken);
  const aligned = opts.aligned === false ? [] : alignedTables(words, lineH, taken, w);
  return [...ruled, ...banded, ...aligned].sort((a, b) => a.box[1] - b.box[1]);
}
