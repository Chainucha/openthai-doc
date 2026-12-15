# Contributing

Bug reports, pages that read wrong and pull requests are welcome.

## Reporting a page that reads wrong

This is the most useful report. Open an issue with:

- the page, **synthetic or redacted**: never attach a real document with personal data
- what the tables should be, and what `readDocument` (or `detectTables`) returned
- the OCR you used, and the version of this package

## Pull requests

1. Fork, then branch from `main`.
2. `npm ci`, then make the change.
3. `npm run typecheck` and `npm test` must pass. CI runs both, plus `npm run build`.
4. Add a test for any change in the rules, in `src/tables.test.ts` or `src/document.test.ts`.
5. If the change moves output on real pages, say which kinds of page change and how.

Keep the rules described in the comment at the top of `src/tables.ts` in step with the code.

## Test pages

Only synthetic or redacted pages may be committed. Real documents stay out of the repo.

## License

By contributing you agree that your contribution is licensed under the Apache License 2.0.
