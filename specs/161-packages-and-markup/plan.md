# Plan: Tokens from npm packages resolve, and exported names work in HTML, Vue, Svelte and Astro

## Design

**Packages.** `src/host/packages.ts` (new) finds each listed package's token files with `vscode.workspace.fs`, which follows the link a package manager leaves at a package's folder and works above the workspace folder. `workspaceIndex.ts` keeps them apart from the workspace's own files and gives them to `core/tokenIndex.ts` last, so everything that lists or edits files is unchanged and everything that resolves a path gains them. A package manager writes one file in `node_modules` when an install ends (`.package-lock.json`, `.modules.yaml`, `.yarn-state.yml`); watching those reads the package again.

The setting names packages, and nothing is guessed: most packages with JSON in them have no tokens, and a package with tokens for four platforms needs a choice only the project can make.

**Markup.** `src/core/embedded.ts` (new, pure) splits a file into parts, each with its language, and gives each part as a text of the whole file's length with everything else blanked, so positions need no adjusting. The scanners in `exportNames.ts` and `hardcoded.ts` run on each part and join the results; a caller passes the file's language as before. No HTML parser: the parts are found by their tags, as the scanners already read code without parsing it.

A file is known by its extension as well as its language, because VS Code knows `.vue`, `.svelte` and `.astro` only once their extension is installed.

## Edge cases

Parts, in `test/core/embedded.test.ts`:

- A `>` or a brace inside an attribute, a `<style>` that never closes, an expression that never closes, an expression with braces inside it.
- `<style lang="scss">`, `lang="less"`, indented Sass; `<script type="application/json">`.
- `accept="image/*"`, which is no comment, and `<!-- var(--x) -->`, which is one.
- Text that reads like a token name (`<p>color primary</p>`), which is not one.
- CRLF line endings, and an Astro file with no frontmatter.

Packages, in `test/host/packages.test.ts`:

- A scoped name, a folder and a file in a package, a name with `..` in it, a package that is not installed.
- A package above the workspace folder, one beside a nested `package.json`, one linked from the same workspace.
- A path both the package and the workspace define, with every set and with a resolver active.
- F2 in a package's own file, and a rename of a workspace token a package also uses.

The command's half of both is in `test/cli/rename.test.ts`.

## Surfaces touched

- `src/core/embedded.ts`, `exportNames.ts`, `hardcoded.ts`, `discovery.ts`; `src/host/packages.ts`, `workspaceIndex.ts`, `exportFeatures.ts`, `codeUsages.ts`, `codeColorSwatches.ts`, `hardcodedValues.ts`, `deprecate.ts`, `diagnostics.ts`, `rename.ts`; `src/cli/`; `package.json`.
- `README.md`, `docs/architecture.md`, `docs/design.md`, `docs/rename-command.md`.
