# Spec: The visual editor's design decisions are written down in the repo

**Issue**: [#167](https://github.com/chrisgriffin/token-atlas/issues/167)

## Overview

The visual editor's design decisions are written nowhere in this repo, so a change can undo one without knowing it was a choice. One short doc lists the ones that still hold, and `CLAUDE.md` points at it.

## User scenarios

- Someone about to change the table, the detail panel or the mode columns reads the doc first and keeps what was decided.

## Functional requirements

- FR-001: each bullet is checked against the code on `develop`; one the code does not match is left out.
- FR-002: each bullet says what the decision is, and why where a reason is known, with no history.
- FR-003: a decision another doc records is a link to it.
- FR-004: `CLAUDE.md` gains one line, away from the lines open pull requests change.

## Success criteria

- [x] `docs/editor-decisions.md` lists each decision that holds on `develop` in a bullet: what it is, and why where a reason is known.
- [x] A decision another doc already records is a link to that doc, not a copy.
- [x] `CLAUDE.md` sends anyone changing the visual editor to the new doc, in one line.
- [x] **Runnable:** `test -f docs/editor-decisions.md && grep -q "docs/editor-decisions.md" CLAUDE.md` exits 0 (exits 1 on `develop`; this work adds the file).
