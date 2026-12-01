// The shapes every step shares. All boxes are in the pixels of the image the tables are detected on.

export type Box = [x0: number, y0: number, x1: number, y1: number];

/** What table detection needs from any OCR: lines and words as axis-aligned boxes, and the typical line height. */
export type TextWord = { text: string; box: Box };
export type TextLine = { text: string; box: Box; words: TextWord[] };
export type TextLayer = { lines: TextLine[]; lineHeight: number };

/** A greyscale image, one byte per pixel, row by row. */
export type Gray = { data: Uint8Array; width: number; height: number };

/** One cell: its top-left grid slot (r, c), its spans, and its box. Grid slots no cell covers are empty. */
export type Cell = { r: number; c: number; rs: number; cs: number; box: Box };
export type Table = { box: Box; rows: number; cols: number; cells: Cell[] };

/** A piece of the page in reading order: running text, or a table with each cell's text in `table.cells` order. */
export type Block =
  | { kind: "text"; top: number; text: string }
  | { kind: "table"; top: number; table: Table; cells: string[] };
