# Spec: Every theme's value shows at once, in the hover and as table columns

**Issue**: [#155](https://github.com/chrisgriffin/token-atlas/issues/155)

## Overview

A token's value in another theme takes a switch to see. The hover card lists the value in every theme, and the visual editor's table gives each theme a column, whichever of the three ways the themes are written: a resolver's modifiers, values per mode inside the token, or one file per theme.

## Functional requirements

- FR-001: the hover card, over token JSON and over code, ends its value with one table per kind of theme, each row a theme's name, the reference it writes, and the value it resolves to.
- FR-002: the kinds are, in this order: **Modes**, every name under `$extensions.mode` that the token writes or reaches through its references; one table per resolver modifier, headed by the modifier's name, with the other modifiers as the active resolution has them or at their default; **By file**, each active file that defines the same path, when no resolver lists the token.
- FR-003: a table whose rows would all repeat the same value is left out, so a token with one value everywhere has the card it has today.
- FR-004: in the visual editor, a file whose tokens write modes gets the mode columns a resolver's mode file has: **Value** for `$value`, then a column per mode, in the order the file first writes them. A file a resolver lists as a mode keeps the resolver's columns.
- FR-005: a cell for a mode the token does not write shows what the mode falls back to, dimmed. An edit writes that mode's entry only, and an entry written as `{ "$value": … }` keeps that form.
- FR-006: the alias picker in a mode's column leaves out references that would be a cycle in that mode, and shows each token's value in it.
- FR-007: `tokenAtlas.modeView` defaults to `sideBySide`. The dropdown picks one mode for both kinds of file; for modes inside tokens it is the editor's own view, not an active set.
- FR-008: Description keeps its column beside the modes when the table is wide enough for both.

## Success criteria

- [ ] Hovering a token, in token JSON or in code, lists its value in every mode it holds or reaches through its references, in every context of a resolver's modifiers, or in each file that defines the same path; a token that is the same everywhere gets no list.
- [ ] A file whose tokens write values under `$extensions.mode` shows a column per mode in the visual editor, and editing a cell changes only that mode's value in the text.
- [ ] A token with no value of its own for a mode shows the value it falls back to, dimmed, and typing over it writes one for that mode only.
- [ ] The visual editor opens side by side unless `tokenAtlas.modeView` says otherwise; the dropdown and the toggle work for both kinds of mode file.
- [ ] **Runnable:** `npx vitest run --coverage.enabled=false test/core/themes.test.ts` passes.

## Out of scope

- Tokens Studio `$themes`: a theme there switches whole sets on and off, and a token's path names its set, so one path has one value in every theme.
- Every theme in the detail panel.
