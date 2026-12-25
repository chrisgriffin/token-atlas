# Plan: Write token files Figma's variable importer accepts, one per theme

## Design

Two pure modules in `src/core/`. `themeSets.ts` answers which themes a set of files makes and what each token is there. `figma.ts` turns each theme into a document in Figma's subset and collects what was left out or changed. The command line and the extension each read their files, call it, write the answer and show the same report, as `rename.ts` is shared today.

`themeSets.ts` builds each theme with `buildTokenIndex`, so aliases and `$extends` across files behave as they do in the editor, and a resolver's with the function behind `contextTokens`. A mode inside tokens is read through `modeLookup`, so a reference takes its target's value in that mode.

The mark on a written file is Figma's own: `"$extensions": { "com.figma.modeName": "dark" }` at the root, which its exports carry. A made-up key would work as well and mean nothing to Figma.

Not built: a plugin, since the importer covers every plan that can hold variables; Tokens Studio's `$themes`, since that tool has its own Figma plugin; splitting a composite token into variables, since the parts would have names no file has.

## Edge cases

Themes, in `test/core/themeSets.test.ts`:

- One file; files that share nothing; two brands with the same paths; `light/color.json` beside `dark/color.json`, with a third file in one of them only.
- Two files whose names differ only in the extension; `theme.json` beside `theme.dark.json`, where one lacks most of the other.
- Two unrelated splits, refused.
- A resolver with no modifier, one, and two; one with an error; one that names a missing file; one with more combinations than anyone would import.
- A named file whose aliases lead to an unnamed file and into a package.
- A file with a JSON error.

Values, in `test/core/figma.test.ts`:

- Each type Figma holds, each it does not, a type it does not know, and a token with no type.
- Color: sRGB, HSL, OKLCH inside and outside sRGB, `"none"`, a CSS string, not a color.
- Size: px, rem at another root size, a string, another unit. Duration: ms and s.
- One font, several, none; a weight as a number, a keyword, neither.
- An alias kept, spelled `$ref`, to a token of another type, to one left out, to nothing, in a circle; a reference inside a value.
- Modes: `$value` equal to one, and equal to none; a mode only some tokens have.
- A token one theme lacks, and one whose type differs between themes; two names that are one in Figma; a token under a token; a `$root` token.
- `com.figma.*` extensions kept, others left behind.

Writing, in `test/cli/figma.test.ts` and `test/host/figma.test.ts`:

- An existing file with and without the mark; two themes with one file name; an earlier run's files in the folder; no token at all; several resolvers; unsaved text.

## Surfaces touched

- `src/core/themeSets.ts`, `figma.ts` (new), `modes.ts`; `src/cli/`; `src/host/figma.ts` (new); `src/extension.ts`; `package.json`.
- `README.md`, `docs/figma.md` (new), `docs/design.md`, `docs/architecture.md`, `docs/rename-command.md`.
