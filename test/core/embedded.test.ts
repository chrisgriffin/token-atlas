/**
 * Reading exported names inside HTML, Vue, Svelte and Astro files (#161): which
 * language each part of a file is, and what the scanners find there.
 */
import { describe, expect, it } from "vitest"
import {
  codeParts,
  isMarkup,
  languageAt,
  MARKUP,
} from "../../src/core/embedded"
import {
  cssVarUsages,
  scanIdentifiers,
  tokenUsages,
} from "../../src/core/exportNames"
import { findLiterals } from "../../src/core/hardcoded"

const VUE = `<script setup lang="ts">
import { colorBrand } from "./tokens"
</script>

<template>
  <!-- <p style="color: var(--color-brand)">old</p> -->
  <p class="bg-[--color-brand]" :style="{ color: colorBrand }">color brand {{ tokens.color.brand }}</p>
</template>

<style lang="scss" scoped>
.a { color: $color-brand; border: 1px solid #0055ff; }
</style>
`
const SVELTE = `<script>
  let on = false
</script>
<p class:on={on && { a: tokens.color.brand }} style="color: var(--color-brand)">{colorBrand} color.brand</p>
<style>p { color: var(--color-brand) }</style>
`
const ASTRO = `---
const ink = tokens.color.brand
---
<p style={\`color: \${colorBrand}\`} title="color.brand">color.brand</p>
<style lang="less">p { color: @color-brand }</style>
`
const HTML = `<!doctype html>
<input accept="image/*" style="color: var(--color-brand)">
<p>color.brand {{ tokens.color.brand }} { colorBrand }</p>
<script type="application/json">{ "x": "--color-brand" }</script>
<script type="module">const a = tokens.color.brand</script>
<style>p { color: var(--color-brand) } /* var(--color-brand) */</style>
`

/** Each part's non-blank text, by language. */
const parts = (text: string, languageId: string) =>
  Object.fromEntries(
    codeParts(text, languageId).map(p => [
      p.languageId,
      p.text.replace(/\s+/g, " ").trim(),
    ]),
  )
/** The names matching color.brand, with their one-based lines. */
const uses = (text: string, languageId: string) =>
  tokenUsages(text, ["color.brand"], k => k, languageId).map(u => {
    const line = text.split("\n")[u.line]
    return `${u.line + 1}: ${line.slice(u.character, u.character + u.length)}`
  })

describe("the parts of a file", () => {
  it("leaves a file of one language whole", () => {
    expect(codeParts("a", "css")).toEqual([{ languageId: "css", text: "a" }])
    expect(codeParts("a")).toEqual([{ languageId: undefined, text: "a" }])
    expect(isMarkup("css")).toBe(false)
    expect(languageAt("a", "css", 0)).toBe("css")
  })

  it("splits styles, scripts, expressions and markup, every position kept", () => {
    for (const { text } of codeParts(VUE, "vue")) {
      expect(text).toHaveLength(VUE.length)
      expect(text.split("\n")).toHaveLength(VUE.split("\n").length)
    }
    const found = parts(VUE, "vue")
    expect(Object.keys(found)).toEqual([MARKUP, "typescript", "scss"])
    expect(found.scss).toBe(
      ".a { color: $color-brand; border: 1px solid #0055ff; }",
    )
    expect(found.typescript).toBe(
      'import { colorBrand } from "./tokens" { color: colorBrand } tokens.color.brand',
    )
  })

  it("reads a brace inside an expression as part of it", () => {
    expect(parts(SVELTE, "svelte").typescript).toBe(
      "let on = false on && { a: tokens.color.brand } colorBrand",
    )
  })

  it("reads Astro's frontmatter as script, and a file without any", () => {
    expect(parts(ASTRO, "astro").typescript).toContain(
      "const ink = tokens.color.brand",
    )
    expect(parts("<p>{a}</p>\n---\n", "astro").typescript).toBe("a")
    expect(parts(ASTRO.replaceAll("\n", "\r\n"), "astro").typescript).toContain(
      "const ink = tokens.color.brand",
    )
  })

  it("reads a template expression only where the language has them", () => {
    expect(parts(HTML, "html").typescript).toBe("const a = tokens.color.brand")
  })

  it.each([
    ['<style title="a>b">x</style>', "css", "x"],
    ["<style define:vars={{ a }}>x</style>", "css", "x"],
    ["<style lang='sass'>x</style>", "sass", "x"],
    ["<style lang=postcss>x</style>", "css", "x"],
    ["<STYLE>x</STYLE>", "css", "x"],
    ["<style>x", "css", "x"],
    ["<!-- <style>x</style> --><style>y</style>", "css", "y"],
    ['<script src="a.js" /><style>x</style>', "css", "x"],
  ])("finds the block in %s", (text, language, content) => {
    expect(parts(text, "astro")[language]).toBe(content)
  })

  it.each([
    ["<script-editor><p>Use color.brand</p></script-editor>", undefined],
    ["<style-guide>a { color: x }</style-guide>", undefined],
    ['<style data-lang="sass">x</style>', ["css", "x"]],
    ['<style :lang="sass">x</style>', ["css", "x"]],
    ["<style/>x</style>", ["css", "x"]],
    [
      "<script>a</script-editor>b</script >c",
      ["typescript", "a</script-editor>b"],
    ],
  ])("reads a name with a hyphen as markup, not a block: %s", (text, block) => {
    const found = parts(text, "html")
    if (block) expect(found[block[0]]).toBe(block[1])
    else expect(Object.keys(found)).toEqual([MARKUP])
  })

  it("reads a bound attribute in either quote, and an empty one as nothing", () => {
    const text = `<p :a='colorBrand' v-if="tokens.x" @b="" #c="d" id="e">`
    expect(parts(text, "vue").typescript).toBe("colorBrand tokens.x d")
  })

  it("keeps an expression still being typed as text", () => {
    expect(Object.keys(parts("<p>{a</p>\n<b>--x</b>", "svelte"))).toEqual([
      MARKUP,
    ])
  })

  it("says which language a position is in, and none in data", () => {
    const at = (needle: string) =>
      languageAt(HTML, "html", HTML.indexOf(needle) + 1)
    expect(at("accept")).toBe(MARKUP)
    expect(at("const a")).toBe("typescript")
    expect(at("p { color")).toBe("css")
    expect(at('{ "x"')).toBeUndefined()
  })
})

describe("exported names", () => {
  it("are found in every part of a Vue file, and in no comment or text", () => {
    expect(uses(VUE, "vue")).toEqual([
      "2: colorBrand",
      "7: --color-brand",
      "7: colorBrand",
      "7: tokens.color.brand",
      "11: $color-brand",
    ])
  })

  it("are found in every part of a Svelte file", () => {
    expect(uses(SVELTE, "svelte")).toEqual([
      "4: tokens.color.brand",
      "4: --color-brand",
      "4: colorBrand",
      "5: --color-brand",
    ])
  })

  it("are found in every part of an Astro file", () => {
    expect(uses(ASTRO, "astro")).toEqual([
      "2: tokens.color.brand",
      "4: colorBrand",
      "5: color-brand", // Less's `@` sits before the name
    ])
  })

  it("are found in HTML, past an attribute that looks like a comment", () => {
    expect(uses(HTML, "html")).toEqual([
      "2: --color-brand",
      "5: tokens.color.brand",
      "6: --color-brand",
    ])
  })

  it("say whether they are a stylesheet's variables", () => {
    const scan = scanIdentifiers(SVELTE, "svelte")
    expect(scan.get("--color-brand")!.map(o => o.variable)).toEqual([
      true,
      true,
    ])
    expect(scan.get("colorBrand")![0].variable).toBeUndefined()
  })
})

describe("var() and literals", () => {
  it("finds each var() in attributes and styles, in order, and none in a script", () => {
    const text = `<p style="color: var(--a)">{"var(--b)"}</p><style>p { color: var(--c, var(--d)) }</style>`
    expect(
      cssVarUsages(text, "svelte").map(u => text.slice(u.start, u.end)),
    ).toEqual(["--a)", "--c, var(--d))", "--d)"])
  })

  it("finds literals in style blocks only, each in its block's language", () => {
    const text = `<p style="color: #111111">#222222</p><style lang="less">p { color: #333333 }</style><style>p { width: 4px; color: #444444 }</style>`
    expect(
      findLiterals(text, "vue").map(l => [
        l.text,
        languageAt(text, "vue", l.start),
      ]),
    ).toEqual([
      ["#333333", "less"],
      ["4px", "css"],
      ["#444444", "css"],
    ])
  })
})
