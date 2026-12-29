# Token Atlas: Visual Design Token Editor

Design tokens in VS Code. Open a [W3C/DTCG token file](https://www.designtokens.org/tr/2025.10/format/) and it behaves like code: completion, hover, go-to-definition, find references, rename, color swatches, and validation. The same features work on the CSS, Sass, and JS your export tool writes, so `var(--color-brand-primary)` resolves back to the token it came from. A visual table editor is one click away for when you want to scan or bulk-edit. Your tokens stay in git as plain JSON with one-line diffs. There is no Figma sync to set up and nothing to subscribe to.

![Hovering an alias in a token file shows the resolved color, its hex and OKLCH values, and WCAG contrast against white and black](media/editor-hover.png)

## Install

Search for **Token Atlas: Visual Design Token Editor** in the Extensions view and click Install. Or press Cmd+P (Ctrl+P) and run `ext install chrisgriffinio.token-atlas`, or from a terminal:

```
code --install-extension chrisgriffinio.token-atlas
```

Needs VS Code 1.90 or newer.

Every [release](https://github.com/chrisgriffin/token-atlas/releases) also carries the `.vsix`, for an editor without Marketplace access. Install it with `code --install-extension token-atlas-<version>.vsix --force`, then reload the window.

## Getting started

1. Open a folder that contains token JSON. Any file with `$value` or `$type` in it counts as a token file, and so does any `.tokens` or `.tokens.json` file. You do not need to configure anything.
2. Hover a token or a `{reference}` to see what it resolves to. Cmd+click a reference to jump to its definition.
3. Start typing `{` inside a `$value` to get completion for every token path in the workspace.
4. Right-click a token file and choose _Reopen Editor With… → Token Editor_ to see the same file as a table.

Want something to poke at first? Run _Token Atlas: Open Example Token File_ from the Command Palette. It opens a practice copy, kept outside your workspace. The guide on VS Code's Welcome page, _Get Started with Token Atlas_, walks through it in four steps: open the example, hover a reference, rename a token, open the table.

For more, clone this repo and open [`examples/`](examples/). Each folder is a different token architecture, from one flat file to multi-brand and resolver setups, with a note on what to try.

## What you get

### In token files

- Completion for `{alias}` references, `$type`, and `colorSpace`.
- Hover cards with the resolved value, the alias chain, hex and OKLCH for colors, px, rem, and pt for dimensions, and the value in every theme when themes differ.
- Inlay hints next to every reference: `{primitive.color.blue-500} = #3b82f6`.
- Color swatches inline, and a checkerboard behind translucent colors in hovers.
- Go to definition and find references across every token file in the workspace.
- Outline view, plus _Go to Symbol in Workspace_ (Cmd+T) by token path.
- Problems for unresolved references, reference cycles, bad values, and tokens that inherit no `$type`.
- Deprecated tokens are struck through everywhere they are used.
- The visual editor's Deprecated field sets `$deprecated` whether `tokenAtlas.deprecationWorkflow` is on or off.
- With `tokenAtlas.deprecationWorkflow` on (off by default): deprecate a token with a reason and a replacement (_Token Atlas: Deprecate Token…_), then move each use with a quick fix, list what still uses it, and get the remaining count before _Remove Deprecated Token_ deletes it. The replacement is written into `$deprecated` itself: `"use {color.border.default} instead"`. Renaming a token keeps its old name as a deprecated alias of the new one, so code outside the workspace keeps working; the notification after the rename offers _Remove alias_, and _Rename Without Alias_ skips the alias. Deleting a token that is still used offers _Deprecate instead_.
- A quick fix that converts old-style string values like `"16px"` to the 2025.10 object form.

![The Problems panel listing an unresolved reference, a reference cycle, and a token with no type](media/problems.png)

### In your code

Token Atlas knows that `--color-brand-primary`, `$color-brand-primary`, `colorBrandPrimary`, and `tokens.color.brand.primary` are all the same token, including when the export adds a prefix like `--ds-`. There is nothing to configure. In CSS, Sass, Less, JS, TS, HTML, Vue, Svelte, and Astro:

- Hover or go to definition on an exported name to reach the token.
- Find references on a token to see where your code uses it.
- Swatches on color values and `var(--token) = #3b82f6` hints.
- Completion when you type `--`, `$`, or `@`, keeping whatever prefix the file already uses.
- Rename (F2) a token and every alias and code usage follows, as one undo step. An agent, a script or a CI job runs the same rename as a [command](docs/rename-command.md).

In a component or HTML file, each part follows its own language: a `<style lang="scss">` block completes `$` names, and a template expression reads like JS.

![Hovering a CSS custom property shows the token it came from, with the file it is defined in](media/code-hover.png)

### The visual editor

Right-click a token file and choose _Reopen Editor With… → Token Editor_. It is a table over the same JSON: grouped by path, swatches on colors, aliases shown with what they resolve to. Open it beside the text editor and the two stay in sync. Every edit you make in the table lands as a one-line change in the file, so diffs stay readable. A file with themes gets a column for each one.

To change several tokens at once, pick their rows: tick the checkbox that shows as you point at a row, Cmd-click (Ctrl-click) a row anywhere, or Shift-click to take every row up to it. From the keyboard, Space picks the current row, Shift with an arrow key takes in the next one, Cmd+A (Ctrl+A) picks every row shown, and Escape lets them go. The bar under the table then changes the type of all of them, deletes them, or, with `tokenAtlas.deprecationWorkflow` on, deprecates them. Each is one undo step. _Delete…_ asks first, with the number of tokens and, where one is deprecated or the workflow is on, the uses they still have. Inherited tokens cannot be picked.

Right-click a token for _Copy Reference_ (its `{reference}`), _Find All References_, _Show in JSON_, _Rename…_ and _Delete_, or a group heading for _Show in JSON_, _Rename…_ and _Delete_. _Find All References_ stays in the visual editor: the token's detail panel opens with a _Referenced by_ section listing the tokens whose values use it, each with its value, and its uses in code by file and line. Click a token in the same file to open its panel, one in another file to open that file in the Token Editor on it, or a use in code to open that file at the line. _Delete_ asks before it removes anything, naming how many tokens a group takes with it: its own keys in the file plus the rows it inherits that leave the view, and, apart, those that groups extending it in the same file inherit; an inherited token, or a heading that `$extends` or a group-level `$ref` alone gives, has no key in the file, so its menu offers _Copy Reference_ only, and its detail panel offers no rename, move or delete. If the Token Editor has closed by the time you confirm _Rename…_ or _Delete_, the command says so and changes nothing. With `tokenAtlas.deprecationWorkflow` on, the same menu carries the deprecation commands that fit the token: _Deprecate Token…_ on one that is not deprecated, _Find Remaining Uses of Deprecated Token_ and _Remove Deprecated Token_ on one that is, and _Rename Without Alias_ on any token or group.

The _Design Tokens_ view in the activity bar lists every token file in the workspace, with its groups. The **+** button creates a new file.

![The Token Editor table beside the JSON it edits, with the Design Tokens view listing the file's groups](media/token-editor.png)

### Themes and brands

When the same token path lives in several files (a light and a dark theme, two brands, web and iOS), the status bar shows which set is active. Click it to switch, and every hover and hint re-resolves.

- A [DTCG resolver](https://www.designtokens.org/tr/2025.10/resolver/) file (`*.resolver.json`) adds each of its resolutions to the picker, such as _theme: dark_. Sources can be whole files, fragments like `theme.tokens.json#/dark`, or inline tokens. The resolver file is validated too.
- Tokens Studio `$themes` show up in the same picker.
- Values written per mode inside a token, `"$extensions": { "mode": { "light": …, "dark": … } }`, are read like `$value`: rename and find references follow their references, and a broken one is a problem on that mode.

You do not have to switch to compare. A hover lists the token's value in each mode, in each context of a resolver's modifiers, or in each file that defines the same path. In the visual editor, a file that a resolver lists as a mode, or whose tokens hold values per mode, has a column for each mode, side by side: an edit in the _dark_ column changes the dark value only, and a dimmed cell is a token with no value of its own for that mode.

The active set is remembered per workspace and never written to the repo.

![The active token set picker in the status bar, listing the resolver's themes](media/active-set.png)

### Tokens from an npm package

Name the packages your project takes its tokens from:

```json
"tokenAtlas.packages": ["@acme/tokens"]
```

References to their tokens resolve, and completion, hovers, hints, swatches, and go to definition work on them, in token files and in code. When a package ships the same tokens for several platforms, name the folder or file you use: `@acme/tokens/dist/web`. A token of your own at the same path wins.

Work in your own files never changes a package: its files stay out of the _Design Tokens_ view, renaming one of its tokens is refused, and beside your own file in the table, a mode whose last file is a package's is read-only. An install or an update is picked up when it finishes.

## Commands

Seven commands in the Command Palette. The last four need `tokenAtlas.deprecationWorkflow` on, and also sit in a token file's right-click menu, acting on the token under the cursor, and in the visual editor's, acting on the row clicked:

| Command                                                | What it does                                                                         |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------ |
| `Token Atlas: New Token File`                          | Asks for a name and creates an empty `<name>.tokens.json`.                           |
| `Token Atlas: Open Current File in Token Editor`       | Opens the active token file as a table.                                              |
| `Token Atlas: Choose Active Token Files`               | The same picker the status bar opens.                                                |
| `Token Atlas: Deprecate Token…`                        | Asks for a reason and a replacement, and writes them into the token's `$deprecated`. |
| `Token Atlas: Find Remaining Uses of Deprecated Token` | Lists every use left across the workspace, opened files or not.                      |
| `Token Atlas: Remove Deprecated Token`                 | Deletes it, first saying how many uses remain if any do.                             |
| `Token Atlas: Rename Without Alias`                    | Renames as F2 does with the workflow off, leaving no deprecated alias behind.        |

In the _Design Tokens_ view, clicking a group opens the table scoped to that group, and clicking a token reveals it: in the table's detail panel if the table is open, otherwise at its line in the JSON.

## Settings

Everything lives under `tokenAtlas.*`. The defaults work for most repos.

| Setting                           | Default                                                                                                                                                                                                 | Does                                                                                         |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `tokenAtlas.include`              | `["**/*.json", "**/*.tokens"]`                                                                                                                                                                          | Files scanned for tokens. Narrow in a huge repo.                                             |
| `tokenAtlas.exclude`              | `["**/node_modules/**", "**/.git/**", "**/dist/**", "**/build/**", "**/out/**", "**/coverage/**", "**/.next/**", "**/.vscode-test/**", "**/package.json", "**/package-lock.json", "**/tsconfig*.json"]` | Files left out of discovery. Replaces the list. JSON over 2 MB never scanned.                |
| `tokenAtlas.packages`             | `[]`                                                                                                                                                                                                    | Installed npm packages whose tokens you use. Read-only.                                      |
| `tokenAtlas.defaultEditor`        | `"text"`                                                                                                                                                                                                | `text` or `visual`                                                                           |
| `tokenAtlas.rootFontSize`         | `16`                                                                                                                                                                                                    | For `px` ↔ `rem` in hovers                                                                   |
| `tokenAtlas.contrastTarget`       | `"AA"`                                                                                                                                                                                                  | WCAG level in color hovers: `AA`, `AA-large`, `AAA`, `AAA-large`, `non-text`                 |
| `tokenAtlas.defaultColorSpace`    | `"srgb"`                                                                                                                                                                                                | Color space for new color tokens                                                             |
| `tokenAtlas.defaultDimensionUnit` | `"px"`                                                                                                                                                                                                  | `px` or `rem` for new dimension tokens                                                       |
| `tokenAtlas.modeView`             | `"sideBySide"`                                                                                                                                                                                          | Files with modes in the visual editor: `single` or `sideBySide`                              |
| `tokenAtlas.validation`           | `"on"`                                                                                                                                                                                                  | DTCG problems and deprecation strikethrough: `on` or `off`                                   |
| `tokenAtlas.pathCollisions`       | `"information"`                                                                                                                                                                                         | A path defined in two files: `information`, `warning`, `off`                                 |
| `tokenAtlas.hardcodedValues`      | `"off"`                                                                                                                                                                                                 | A literal in a stylesheet that equals a token: `off`, `hint`, `warning`. Quick fix swaps it. |
| `tokenAtlas.unusedTokens`         | `"off"`                                                                                                                                                                                                 | Tokens nothing uses: `off`, `hint`, `information`. Scans every code file.                    |
| `tokenAtlas.codeColorSwatches`    | `true`                                                                                                                                                                                                  | Swatches on color tokens in code                                                             |
| `tokenAtlas.inlayHints`           | `true`                                                                                                                                                                                                  | `= value` hints on references and `var(--token)`                                             |
| `tokenAtlas.deprecationWorkflow`  | `false`                                                                                                                                                                                                 | The deprecate commands and quick fix; rename keeps the old name as an alias                  |

The defaults come from `package.json`, and a test fails if this table drifts from it.

Two settings are off by default because they scan every code file in the workspace: `tokenAtlas.hardcodedValues` flags a literal `#3b82f6` in a stylesheet or `<style>` block that matches a token and offers to swap it (never for a primitive in a tier your stylesheets never name, since your build may not ship it as a variable), and `tokenAtlas.unusedTokens` flags tokens nothing references. Turn them on when you want a cleanup pass.

## Lint

Token Atlas can check your own naming and tiering conventions. Put a `token-atlas.lint.json` at the workspace root; without one, nothing runs. The file has schema completion.

```json
{
  "tiers": ["base", "system", "component"],
  "vocabularies": [
    { "paths": ["system.radius"], "values": ["none", "sm", "md", "lg"] }
  ],
  "rampPaths": ["base.color.*"],
  "naming": { "case": "kebab-case" },
  "contrastPairs": [
    { "foreground": "system.color.text", "background": "system.color.surface" }
  ],
  "rules": { "token-atlas/tier-alias-inverted": "error" }
}
```

| Rule                                | Flags                                                |
| ----------------------------------- | ---------------------------------------------------- |
| `token-atlas/tier-alias-inverted`   | An alias pointing up a tier                          |
| `token-atlas/vocabulary-invalid`    | A name outside the allowed set for its path          |
| `token-atlas/ramp-not-monotonic`    | A color ramp step whose lightness runs the wrong way |
| `token-atlas/name-case`             | A name not in the configured case                    |
| `token-atlas/contrast-insufficient` | A foreground/background pair below its WCAG target   |

Each rule is `"off"`, `"warn"` (the default), or `"error"`. Findings show up in Problems on save.

The contrast and color ramp rules check every theme, whether it is a mode written inside the tokens or a context of a resolver, and the message names the ones that fail. A resolver's modifiers are checked one at a time, with the others at their default or at the active set's choice.

## DTCG support

Token Atlas targets the Design Tokens Format Module **2025.10**, the first stable release: groups, `$type` inheritance, `{alias}` and `$ref` references, `$extends`, validation of every value type, and color math through [colorjs.io](https://colorjs.io). Color values are objects (`{ "colorSpace": "srgb", "components": [0.231, 0.51, 0.965] }`) and dimensions are `{ "value": 16, "unit": "px" }`. The quick fix in the editor upgrades older string values for you.

A group's `$root` token and references through it, like `{spacing.2.$root}`, are supported. If your file declares the DTCG 2025.10 schema in `$schema`, VS Code's own JSON validation may still flag such a reference with an "Incorrect type" warning (for example `Incorrect type. Expected "object".` on a dimension or color, or `Expected "number".` on a number): that warning comes from the schema, whose reference pattern rejects a path segment starting with `$`, not from Token Atlas. Remove the `$schema` line, or ignore that one warning.

## Contributing

How the code is laid out: [docs/architecture.md](docs/architecture.md). Press F5 to run the extension against `examples/` in a development host.

## Author

Made by [Chris Griffin](https://chrisgriffin.io).

## License

MIT © 2026 Chris Griffin
