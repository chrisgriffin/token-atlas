# Spec: Write token files Figma's variable importer accepts, one per theme

**Issue**: [#163](https://github.com/chrisgriffin/token-atlas/issues/163)

## Overview

Figma imports variables from design token files, in its own subset of the format, and does not say what it leaves out. A command writes files in that subset from the tokens a project already has, one per theme, and names every token that Figma cannot hold.

## Functional requirements

- FR-001: `token-atlas to-figma [file…]` writes the files from a folder. `Token Atlas: Write Files for Figma` does the same from the workspace, unsaved edits included. Both run the same code on the same rules.
- FR-002: with no file named, a folder's one resolver decides which files make up which theme; with several resolvers the command asks for one. With no resolver, every token file counts.
- FR-003: a theme is a resolver's combination of contexts, or a file among several that define the same tokens. Each mode written inside tokens is a theme of its own, within each of those. `$value` is a theme named `default` only when no mode holds the same values.
- FR-004: files that define the same tokens are named by the part of their paths that differs (`light.tokens.json`, `dark/color.json`), and files with the same name are one theme. A file that defines no token of the others belongs to every theme. When one file defines everything the others do and more, the others take what they lack from it, and the output says so.
- FR-005: files that split in two unrelated ways (light and dark, compact and cozy) are refused: only a resolver says how they combine.
- FR-006: a file is `<theme>.tokens.json`, since Figma names the mode after the file, with the theme's name at its root as Figma's own export has it.
- FR-007: values are written in the forms Figma documents: colors in sRGB or HSL, sizes in px at `tokenAtlas.rootFontSize`, durations in seconds, one font name, font weights as numbers, booleans as 0 or 1 marked `com.figma.type`. Values written as strings before 2025.10 are read too.
- FR-008: an alias stays an alias when its target is in the files with the same type. Otherwise the value is written, and the token is listed.
- FR-009: a token goes in every file or in none, since Figma creates only variables that are in all of them. A token left out is listed with the reason: its type, a broken reference, a theme that lacks it, or a name Figma would give twice.
- FR-010: a token an alias points at in another file, or in a package from `tokenAtlas.packages`, comes along.
- FR-011: files go in `dist/figma`, or the folder `tokenAtlas.figmaFolder` or `--out` names. An existing file is replaced only when it carries Figma's mark; a file with that mark is never read as a source unless it is named.
- FR-012: a file with a JSON error, or a source a resolver names that is not there, stops the command before anything is written.
- FR-013: `--dry-run` writes nothing and reports the same; `--json` prints the report as JSON.

## Success criteria

- [ ] `token-atlas to-figma` and the command `Token Atlas: Write Files for Figma` write one file per theme, `<theme>.tokens.json`. A theme is a mode written inside tokens, a context of a resolver, or one of several files that define the same tokens.
- [ ] Each color, dimension, duration, number, string, boolean, font family and font weight token keeps its name, its value and the alias it points at, in the form [Figma documents](https://help.figma.com/hc/en-us/articles/15343816063383-Modes-for-variables).
- [ ] A token Figma cannot hold is listed by name with the reason, and so is a token written with a difference, such as a color outside sRGB.
- [ ] No file is overwritten unless it is one Figma or this command wrote.
- [ ] **Runnable:** `npx vitest run --coverage.enabled=false test/core/figma.test.ts` exits 0. The file does not exist on `develop`.
