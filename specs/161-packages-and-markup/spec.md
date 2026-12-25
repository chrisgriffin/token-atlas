# Spec: Tokens from npm packages resolve, and exported names work in HTML, Vue, Svelte and Astro

**Issue**: [#161](https://github.com/chrisgriffin/token-atlas/issues/161)

## Overview

A product that installs its design system from npm has its tokens in `node_modules`, which the extension leaves out, and often writes its styles in component files the extension does not read. It reads both: the packages a new setting names, and the styles, scripts and markup inside HTML, Vue, Svelte and Astro files.

## Functional requirements

- FR-001: `tokenAtlas.packages` lists installed packages, `[]` by default. `@acme/tokens` reads every token file in the package; `@acme/tokens/dist/web` or `@acme/tokens/tokens.json` reads that folder or file only.
- FR-002: a package is found as Node finds it: in `node_modules` of the workspace folder or a folder above it, then beside any `package.json` in the workspace. The first one found counts.
- FR-003: a package's tokens come after every workspace file's, whichever set is active, so a workspace token at the same path wins. Its own references resolve within it first.
- FR-004: a package's files are not the workspace's: they are not in the Design Tokens view, the set picker, find references, the collision check or the unused check, and no rename, deprecation or removal edits them.
- FR-005: renaming a token whose only definition is in a package is refused with a message that names the reason, in the editor and in the command.
- FR-006: an install or an update is read once it finishes. A listed package that is not installed is named in one warning per window.
- FR-007: in a file with the extension `.html`, `.htm`, `.vue`, `.svelte` or `.astro`, or that language, each part is read as what it is: a `<style>` block as CSS, or the language its `lang` names; a `<script>` block, Astro's frontmatter and a template expression as JS; the rest as markup, where only a `--name` can name a token. An HTML comment and a script of data (`type="application/json"`) hold none.
- FR-008: hover, go to definition, completion, `var()` hints, swatches, find references, rename, the deprecation strike-through and its fix, and the unused check work in those parts by the same rules as in a file of that part's language.
- FR-009: the hardcoded value check reads `<style>` blocks, and a fix is spelled for the block's language.
- FR-010: `token-atlas rename` reads both the same way.

## Success criteria

- [ ] Packages named in a new setting, `tokenAtlas.packages`, add their tokens to the workspace: references to them resolve, and completion, hover, hints and go to definition work on them. A workspace token at the same path wins, and an install or an update is picked up without a reload.
- [ ] Nothing writes to a package: a rename leaves its files alone and says so when the token is one of its own, in the editor and in `token-atlas rename`.
- [ ] In HTML, Vue, Svelte and Astro files, exported names get hover, go to definition, completion, `var()` hints, swatches, find references, rename and the deprecation strike-through: in styles, scripts, attributes and template expressions, with no language extension needed.
- [ ] The off-by-default hardcoded value check reads `<style>` blocks in those files, and writes the replacement in the block's own language.
- [ ] **Runnable:** `npx vitest run --coverage.enabled=false test/core/embedded.test.ts test/host/packages.test.ts` passes.
