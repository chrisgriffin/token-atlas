# Plan: Bulk edit in the table

## One undo step

Each core `compute…Edits` reads the text it is about to change, and two of them on neighboring tokens can touch the same comma. `combineEdits(text, steps)` in `src/core/serialize.ts` runs the steps one after another on a copy of the text, and returns the whole run as one set of ranged edits against the original. The host puts that in one `WorkspaceEdit`. The single-row type change uses it too, so a type and its starting value become one undo step instead of two.

## Selection

The selection is the editor's own state, held in `App`: which rows are picked, and the row a Shift-click counts from. `src/webview/lib/picked.ts` holds the rules as pure functions. The list of rows the table shows moves to `src/webview/lib/sections.ts`, so the bar and the table cannot disagree about which rows those are.

## Host

Three intents, each with a list of paths: `setTypes`, `deprecateNodes`, `deleteNodes`. The prompts and the counts of uses stay in `deprecate.ts`, which learns to count for several tokens in one read of the workspace. `EditorSettings` gains `deprecationWorkflow`.

## Edge cases

- The file changed between the click and the intent: a path that is gone is skipped.
- A selected token is renamed or deleted elsewhere: it leaves the selection.
- One selected token refers to another: deleting both leaves no broken use, so it is not counted.

## Overlap with the pinned Name column

That change touches the column widths and the sticky cells. This one adds a checkbox inside the name cell and moves the list of rows out of `Table.tsx`.

## Surfaces touched

- `src/core/serialize.ts`, `src/shared/protocol.ts`, `src/host/tokenEditorProvider.ts`, `src/host/deprecate.ts`, `src/webview/`, `docs/editor-decisions.md`, `README.md`.
