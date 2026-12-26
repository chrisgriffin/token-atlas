# Spec: Bulk edit in the table

**Issue**: [#177](https://github.com/chrisgriffin/token-atlas/issues/177)

## Overview

Select several rows of the visual editor's table, then change their type, deprecate them or delete them as one step.

## Functional requirements

### Selecting

- FR-001: each token row has a checkbox before its name. It shows on hover, on the current row, and on every row while anything is selected.
- FR-002: Cmd or Ctrl-click anywhere on a row adds it to the selection or takes it out. Shift-click selects every row from the last one picked to this one. Neither starts an edit.
- FR-003: from the keyboard, Space selects the current row, Shift with an arrow key extends the selection, Cmd or Ctrl+A selects every row shown, and Escape clears it (after it has closed an open panel).
- FR-004: a plain click does what it does today and leaves the selection as it is.
- FR-005: an inherited token has no checkbox and is skipped by every way of selecting.
- FR-006: an action covers the selected rows that are shown. A row the filter or the group hides stays selected, is not counted, and is not changed.

### Acting

- FR-007: while rows are selected, a bar under the table gives the count, Change type, Deprecate, Delete and Clear selection. It takes no space from the rows above, so none moves as it appears.
- FR-008: each action is one undo step, and writes the bytes the same changes would write one at a time.
- FR-009: Change type offers the types the detail panel does. A new token that still holds its placeholder gets the type's starting value, as it does there.
- FR-010: Deprecate is offered only with `tokenAtlas.deprecationWorkflow` on. It asks for one reason and one replacement, and offers only tokens every selected one could use. A token already deprecated keeps its reason.
- FR-011: Delete asks once, with the number of tokens and the uses that would be left. The uses counted are those the single delete counts, except a use inside a token that is going too. Where the single delete offers to deprecate instead, so does this.

## Out of scope

Moving tokens to another group: there is no single-row version to reuse (see the issue).

## Success criteria

- [ ] Rows are selected with a checkbox, Shift-click, Cmd or Ctrl-click, and the keyboard. A plain click in an editable cell still starts the edit.
- [ ] With rows selected, a bar offers Change type, Deprecate (only with `tokenAtlas.deprecationWorkflow` on) and Delete. Each is one undo step and one clean diff.
- [ ] Delete asks first, with the number of tokens and the uses they still have.
- [ ] Inherited tokens cannot be selected.
- [ ] **Runnable:** `npx vitest run --coverage.enabled=false test/webview/bulkEdit.test.tsx test/host/bulk-edit.test.ts test/core/combineEdits.test.ts` exits 0.
