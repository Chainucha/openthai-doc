// openthai-doc: tables and page layout from a page image plus any OCR's word boxes.

export type { Block, Box, Cell, Gray, Table, TextLayer, TextLine, TextWord } from "./types.js";
export { type Document, type OcrPage, readDocument } from "./document.js";
export { grayFromBgr, grayFromRgb, textLayer } from "./input.js";
export { type TableOptions, detectTables } from "./tables.js";
export { place } from "./place.js";
export { toMarkdown } from "./render.js";
