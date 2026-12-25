# Plan: The visual editor draws only the rows on screen

## Design

`src/webview/lib/rowWindow.ts` (new, pure) takes each section's row count, the two row heights, the band to draw and the rows to keep, and returns what to draw in order: a gap of so many pixels, or a section with its rows and the gaps between them. `Table.tsx` draws that, as table rows, so the columns, the sticky headings and the markup stay as they are.

The band follows the scroll position in steps, so a small scroll draws nothing new. The heights are read off the first row and heading drawn, since a person's font settings change them. No library: the rows are one height, the headings another, and a table with sticky group headings is what the general ones do not cover.

`AliasSelect` asks whether any token fits, which stops at the first, and lists them only when it opens.

## Edge cases

- A file whose only section has no heading, and a group with a heading and no rows.
- A kept row far from the band: its section is drawn around it, with gaps on both sides.
- The filter shortens the list below the scroll position: the browser scrolls back and the band follows.
- No layout yet (first render): the window's height and the stylesheet's row heights stand in.

## Surfaces touched

- `src/webview/lib/rowWindow.ts`, `src/webview/components/Table.tsx`, `src/webview/styles.ts`, `docs/design.md`, `docs/architecture.md`.
