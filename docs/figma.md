# Tokens in Figma

Token Atlas writes your tokens as files that Figma's own variable importer reads: one file per theme, which becomes one mode. No plugin is involved. Figma's import needs a Professional, Organization, Enterprise, Education or Government plan.

## Bring tokens into Figma

1. Run **Token Atlas: Write Files for Figma** from the Command Palette, or [`token-atlas to-figma`](./command-line.md#write-files-for-figma) in a terminal. The files go in `dist/figma`, or the folder in `tokenAtlas.figmaFolder`.
2. In Figma, open **Variables**, create a collection and drop all the files on it at once. Each file becomes a mode with the file's name.

Later, write the files again and use **Import mode** on each mode of the collection. Figma updates the variables whose name and type match.

The command replaces only files that Figma or an earlier run wrote. If your folder for them is not under `dist`, `build` or `out`, add it to `tokenAtlas.exclude`, or the editor reads them as tokens.

## What becomes a theme

- **A resolver:** each combination of its modifiers' contexts, such as `light` and `dark`.
- **Files that define the same tokens:** one theme per file, named by the part of the path that differs. `light.tokens.json` and `dark.tokens.json` give `light` and `dark`, and so do `light/color.json` and `dark/color.json`. A file that shares no token with the others is in every theme.
- **Modes inside tokens:** each mode under `$extensions.mode`. `$value` gets a file of its own, `default`, only when no mode has the same values. When files or a resolver make the themes, a mode named like one of them is that theme.

When one file defines every token and another overrides some of them, the second takes the rest from the first, and the report says so. Files that split in two ways, such as light and dark beside compact and cozy, need a resolver to say how they combine.

## What each token becomes

Names, descriptions and aliases carry over. An alias into another file or an installed package brings its target along, into every theme.

| Token                         | In Figma                                                                             |
| ----------------------------- | ------------------------------------------------------------------------------------ |
| `color`                       | A color. sRGB and HSL stay as they are; any other space is converted to sRGB         |
| `dimension`                   | A number of px. `rem` is converted at `tokenAtlas.rootFontSize`                      |
| `duration`                    | A number of seconds                                                                  |
| `number`, `string`, `boolean` | The same                                                                             |
| `fontFamily`                  | A string: the first font of the list                                                 |
| `fontWeight`                  | A number: `bold` is 700                                                              |
| Any other type                | Nothing. A variable holds one value, so a shadow or a cubic Bézier curve is left out |

The report lists every token left out, with the reason, and every one written with a difference: a color outside sRGB, a font list cut to one, an alias written as its value. Figma skips what it cannot read without a word, so the list is the only place you see it.

A token has to be in every theme with the same type. One that a theme lacks is left out of all of them.

Tokens Studio's `$themes` are not read. That tool brings its sets into Figma with its own plugin.
