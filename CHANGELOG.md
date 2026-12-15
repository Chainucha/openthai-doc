# Changelog

All notable changes to this package. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and the package uses [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.1.0] - 2026-12-15

First release.

### Added

- `detectTables`: ruled tables, header-band tables and aligned tables from a greyscale page and word boxes, with
  spanning cells. Options `list`, `contrast` and `aligned`.
- `readDocument`: tables, reading order and Markdown from one openthai-line-ocr result, found on the upright image.
- `place` and `toMarkdown`: the page in reading order, tables as HTML so spans survive.
- `grayFromRgb`, `grayFromBgr` and `textLayer` for input from any OCR.
- Faint rules, touching boxes cut apart, summary lines split into rows, wrapped descriptions kept in their row, and a
  totals box under the right-hand columns kept in the table.

[Unreleased]: https://github.com/Chainucha/openthai-doc/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/Chainucha/openthai-doc/releases/tag/v0.1.0
