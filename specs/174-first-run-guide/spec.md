# Spec: A first-run guide

**Issue**: [#174](https://github.com/chrisgriffin/token-atlas/issues/174)

## Overview

VS Code shows an extension's walkthrough on its Welcome page, and opens it after the install. Token Atlas gets one with four steps that work on a practice file.

## Functional requirements

- FR-001: four steps, in this order: open an example token file, hover a reference, rename a token, open the table.
- FR-002: the example ships in the package. Opening it copies it into the extension's own storage and opens the copy as text, whatever `tokenAtlas.defaultEditor` says, with the cursor on the token the rename step names.
- FR-003: opening it again opens the same copy with the user's changes; nothing is overwritten.
- FR-004: nothing is written to the workspace. A rename in a file outside every workspace folder changes that file only, and a search for a token's uses that starts there stays there too.
- FR-005: each step checks itself off when the thing is done.
- FR-006: each step has a picture from the running extension, for light and dark themes.

## Success criteria

- [ ] The Welcome page lists the guide with four steps: open an example token file, hover a reference, rename a token, open the table.
- [ ] The example opens from the packaged extension, with no clone and no network, as a practice copy in the extension's own storage. Nothing is written to the workspace.
- [ ] Renaming a token in a file outside the workspace changes that file only.
- [ ] The README's Getting started points at the guide and the example.
- [ ] **Runnable:** `npx vitest run --coverage.enabled=false test/ci/walkthrough.test.ts test/host/example.test.ts` exits 0.
