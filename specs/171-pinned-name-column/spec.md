# Spec: The Name column stays in view while the table scrolls sideways

**Issue**: [#171](https://github.com/chrisgriffin/token-atlas/issues/171)

## Overview

Side by side, every theme gets a column, and the table squeezes them all into the window. The columns keep a readable width instead. When they do not fit, the table scrolls sideways and the Name column stays where it is.

## Functional requirements

- FR-001: side by side, each mode column and Description is at least 180px wide; the table grows past the view when they need more than it has.
- FR-002: while the table is wider than the view, the Name column stays at the left edge, with a divider on its right that has no gap from the header down.
- FR-003: the column header stays at the top and group headings under it, as before; a group's names stay in view sideways too, and the Name heading stays on top of both.
- FR-004: nothing that scrolls under a pinned cell shows through it: on hover, on the selected row, while a row is dragged, in light, dark and high contrast themes.
- FR-005: Name still resizes by drag and by arrow key, and a canceled drag goes back and saves nothing.
- FR-006: a control reached with Tab comes into view clear of the Name column.
- FR-007: a table with one value column has the same markup size, widths and colors as before.

## Success criteria

- [ ] With more mode columns than fit, the table scrolls sideways and every token's name stays in view.
- [ ] Group headings and the column header stay in place in both directions, the corner where they meet the Name column included, with no gap at the pinned column's edge.
- [ ] Resizing a column works as before, and a canceled drag goes back to the width it started from and saves nothing.
- [ ] A file with one value column looks the same as before.
- [ ] **Runnable:** `npx vitest run --coverage.enabled=false test/webview/pinnedName.test.tsx` exits 0.
