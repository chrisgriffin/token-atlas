# Spec: The visual editor draws only the rows on screen

**Issue**: [#157](https://github.com/chrisgriffin/token-atlas/issues/157)

## Overview

The table draws every row of a file, and for each row works out which tokens it may alias, so its cost grows with the square of the file. It draws the rows on screen and a margin around them, and works out a row's aliases when its picker opens.

## Functional requirements

- FR-001: the table draws the rows in view and a margin above and below; empty space of the right height stands in for the rest, so the scrollbar and every row's place are what they were.
- FR-002: the heading of the group being scrolled through stays pinned under the column header.
- FR-003: the selected row, the row with keyboard focus, the row being dragged and any row holding a focused control stay drawn wherever the table is scrolled.
- FR-004: Up, Down, Home and End bring the row they land on into view, clear of the pinned headings; so does a selection made outside the table.
- FR-005: the table reports its full row count, headings included, and each drawn row its place in it.
- FR-006: the filter and the group scope work on every token, drawn or not.

## Success criteria

- [ ] The table draws only the rows on screen and a margin around them, whatever the file's size; scrolling, the filter and a group's scope show the same rows as before, with the current group's heading still pinned at the top.
- [ ] Arrow keys, Home and End reach every row and bring it into view, and Tab reaches the selected row's controls wherever it is.
- [ ] A screen reader hears the file's full row count and each row's place in it.
- [ ] An edit, a drag or an open picker survives its row scrolling out of view.
- [ ] **Runnable:** `npx vitest run --coverage.enabled=false test/webview/rowWindow.test.tsx` passes.
