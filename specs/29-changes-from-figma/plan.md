# Plan: Bring variables changed in Figma back to the token files

## Design

`src/core/figma.ts` already works out what each token is in each theme, in Figma's terms. That step becomes a function of its own, `figmaThemes`, and the return trip in `src/core/fromFigma.ts` compares an export against it. Nothing has to be stored between the two trips: the token files as they are now are the other side of the comparison.

What a token should hold afterward is decided for all its themes at once, and then written with the fewest entries: `$value` first, then each mode that differs from it. A token that several themes read from one file is written only when they agree.

Edits come from a new function in `serialize.ts` that walks an old and a new value together and replaces the leaves that differ. Each token's edits become one, inside that token.

The command line shows the lines as `rename --dry-run` does. The editor lists the changes in a quick pick, all ticked. VS Code's refactor preview was tried first: it leaves such edits unticked, so Apply writes nothing, and it shows a changed number as the digits that differ.

Not built: adding a token for a new variable, since Figma does not say which file it belongs in; deleting a token, since code may use it; reading the `.zip` Figma makes of several modes, which every system unpacks.

## Edge cases

The trip, in `test/core/figmaRoundTrip.test.ts`:

- Every example out and back; the same in Figma's own spelling: numbers for sizes and durations, uppercase hex, single-precision components.

Changes, in `test/core/fromFigma.test.ts`:

- Each type, in each form a file can have: color in sRGB, HSL, OKLCH, with and without `hex` and `alpha`, as a string; `rem`, `px`, a string; `ms`, `s`; one font and several; a weight, a boolean, a string.
- An alias to another token, an alias that became a value, a value that became an alias, a `$ref`, an alias in another collection, one to nothing.
- Modes: the one `$value` stands for, another, one with no entry yet, two at once, an entry written as `{ "$value" }`.
- Files: a theme's own file, a shared file changed in every theme and in one, a resolver's file, a fragment of a file, tokens inside the resolver.
- Names: one mode and one theme with different names, a mode no theme has, none that match, two collections with the same modes, a browser's `(1)` copy.
- A new variable, a deleted one, another type, a package's token, an inherited one.

Edits, in `test/core/fromFigma.test.ts`: a comment inside the token, a value on one line and on several, CRLF, two tokens beside each other.

Surfaces, in `test/cli/fromFigma.test.ts` and `test/host/fromFigma.test.ts`: shown and not written, `--write`, `--json`, a folder, a file that is not an export, no change, unsaved text, the list canceled.

## Surfaces touched

- `src/core/fromFigma.ts` (new), `figma.ts`, `themeSets.ts`, `modes.ts`, `serialize.ts`; `src/cli/`; `src/host/figma.ts`; `package.json`.
- `README.md`, `docs/figma.md`, `docs/command-line.md`, `docs/design.md`, `docs/architecture.md`.
