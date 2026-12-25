# Spec: Bring variables changed in Figma back to the token files

**Issue**: [#29](https://github.com/chrisgriffin/token-atlas/issues/29)

## Overview

A designer changes variables in Figma and exports them. A command compares the export with the token files the variables came from, shows each change, and writes the ones accepted as small edits.

## Functional requirements

- FR-001: `token-atlas from-figma <file or folder>…` reads files Figma exported. `Token Atlas: Bring Changes Back from Figma` asks for them. Both compare them with what **Write Files for Figma** would write now, so only what differs from the token files is a change.
- FR-002: an exported file is matched to a theme by its mode's name. One file and one theme match whatever their names. A mode that matches no theme is named; when none does, the command stops.
- FR-003: a change is a value or an alias that differs. Rounding is not a change: Figma stores colors and numbers in fewer digits than a file does.
- FR-004: a change is written where the theme's value is: the mode's entry in the token, its `$value`, or the theme's own file. `$value` follows the mode that stood in for it. A token with no entry for a mode gets one when only that mode changed.
- FR-005: a new value keeps the form the token has: its color space, `rem` or `px`, `ms` or `s`, the rest of a font list, a string written before 2025.10. An alias is written as a reference, `{group.token}` or a `$ref`.
- FR-006: an edit replaces only the parts of a value that differ. Everything else in the file keeps its bytes.
- FR-007: nothing is written until it has been shown. The command shows the lines and writes them only with `--write`. The editor lists them, each with its old and new value, all ticked, and writes the ones left ticked.
- FR-008: listed by name with the reason, and not written: a variable no token file has, a token that is no longer in Figma, an alias to a variable no file has, a value of another type, a token an installed package defines or that only `$extends` gives, and a change in one theme to a token that one file holds for several.
- FR-009: `--tokens <file>`, once per file, names the token files or the resolver the variables were written from.

## Success criteria

- [ ] A file or folder Figma exported is compared with the token files it came from, and each variable whose value or alias changed in Figma becomes an edit to the token that holds it, in the theme that changed.
- [ ] The edits are minimal: formatting, comments, `$description` and `$extensions` on untouched tokens stay byte for byte, and a value keeps the unit and color space its file uses.
- [ ] Nothing is written before the changes are shown, in the extension and in the command.
- [ ] A change that cannot be written back is listed by name with the reason: a variable no token file has, one deleted in Figma, one a package defines.
- [ ] **Runnable:** `npx vitest run --coverage.enabled=false test/core/figmaRoundTrip.test.ts` exits 0. It sends every folder under `examples/` out and back and expects no edit. The file does not exist on `develop`.
