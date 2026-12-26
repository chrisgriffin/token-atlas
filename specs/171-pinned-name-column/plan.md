# Plan: The Name column stays in view while the table scrolls sideways

## Design

`Table.tsx` already knows the view's width and each column's. It adds up what the columns need side by side; past the view, it gives the table that minimum width and the class `scrolls`. Every pinning rule in `styles.ts` hangs on that class, so a table that fits is drawn as it was. The scroller around the table (`App.tsx`) already scrolls both ways.

CSS `position: sticky` does the pinning; nothing listens to the scroll. Rows have separate borders since #157, so the divider is the pinned cell's own right border and the collapsed-border gap does not arise.

## Edge cases

Each has a test in `test/webview/pinnedName.test.tsx`, or a measurement in VS Code where layout decides.

- Name's default is a share of the view, not of the wider table, and no less than 160px.
- A saved Name width still leaves room beside it in a narrow view.
- A theme with see-through row colors: they are laid over the editor's background.
- A heading path longer than the view ends in an ellipsis inside the view.
- One mode at a time, one value column, and few enough modes to fit: no pinning.

## Surfaces touched

- `src/webview/components/Table.tsx`, `src/webview/styles.ts`, `docs/editor-decisions.md`.
