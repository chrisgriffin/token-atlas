/**
 * What each token becomes in the files Figma's importer reads, and what is
 * said of each one it cannot hold. The forms are the ones Figma documents:
 * https://help.figma.com/hc/en-us/articles/15343816063383-Modes-for-variables
 */
import { readdirSync, readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import {
  describeFigmaExport,
  figmaExport,
  fileSets,
  isFigmaFile,
  resolverSets,
  ThemeSetError,
  type FigmaExport,
} from "../../src/core"

type Json = ReturnType<typeof JSON.parse>
const out = (files: Record<string, object>, rootPx = 16) =>
  figmaExport(
    fileSets(
      Object.entries(files).map(([uri, tokens]) => ({
        uri,
        text: JSON.stringify(tokens),
      })),
    ),
    rootPx,
  )
const one = (tokens: object, rootPx?: number) =>
  out({ "tokens.json": tokens }, rootPx)
const read = (result: FigmaExport, i = 0): Json =>
  JSON.parse(result.files[i].text)
/** One token's variable, or the reason it has none. */
const written = (token: object, rootPx?: number): Json => {
  const result = one({ t: token }, rootPx)
  return result.left[0]?.reason ?? read(result).t
}
const color = (colorSpace: string, components: unknown[], rest = {}) => ({
  $type: "color",
  $value: { colorSpace, components, ...rest },
})
const number = ($value: unknown) => ({ $type: "number", $value })
const mode = ($value: unknown, modes: object) => ({
  $type: "number",
  $value,
  $extensions: { mode: modes },
})

describe("a file for Figma", () => {
  it("nests groups, names the mode at the root and keeps the description", () => {
    const result = one({
      size: {
        $type: "number",
        $description: "The group's own",
        small: { $value: 4, $description: "Tight", $deprecated: true },
      },
    })
    expect(result.files).toHaveLength(1)
    expect(result.files[0].name).toBe("default.tokens.json")
    expect(result.files[0].text).toBe(`{
  "size": {
    "small": {
      "$type": "number",
      "$value": 4,
      "$description": "Tight"
    }
  },
  "$extensions": {
    "com.figma.modeName": "default"
  }
}
`)
    expect(isFigmaFile(result.files[0].text)).toBe(true)
    expect(isFigmaFile(JSON.stringify({ t: number(1) }))).toBe(false)
  })

  it("keeps what Figma stores with a variable, and no other extension", () => {
    expect(
      written({
        ...number(1),
        $extensions: { "com.figma.scopes": ["GAP"], "org.other": 1 },
      }),
    ).toEqual({ ...number(1), $extensions: { "com.figma.scopes": ["GAP"] } })
  })
})

describe("colors", () => {
  it("keeps sRGB and HSL as they are, with an alpha and a hex", () => {
    expect(written(color("srgb", [0.123456, 0, 1])).$value).toEqual({
      colorSpace: "srgb",
      components: [0.123456, 0, 1],
      alpha: 1,
      hex: "#1f00ff",
    })
    expect(
      written(color("hsl", [120, 100, 25], { alpha: 0.5 })).$value,
    ).toEqual({
      colorSpace: "hsl",
      components: [120, 100, 25],
      alpha: 0.5,
      hex: "#008000",
    })
    expect(written(color("srgb", ["none", 0, 0])).$value.components).toEqual([
      0, 0, 0,
    ])
  })

  it("writes any other space in sRGB, and says so once", () => {
    const result = one({
      a: color("oklch", [0.5, 0.1, 250]),
      b: color("oklch", [0.6, 0.1, 250]),
    })
    expect(read(result).a.$value.colorSpace).toBe("srgb")
    expect(result.changed).toEqual([])
    expect(result.notes).toEqual([
      "Colors in oklch are written in sRGB: 2 tokens.",
    ])
  })

  it("names a color outside sRGB and gives the nearest one inside", () => {
    const result = one({ wide: color("display-p3", [0, 1, 0]) })
    const { components, hex } = read(result).wide.$value
    expect(components.every((c: number) => c >= 0 && c <= 1)).toBe(true)
    expect(result.changed).toEqual([
      {
        token: "wide",
        note: `${hex}, the nearest color in sRGB to its own`,
      },
    ])
    expect(result.notes).toEqual([])
    expect(one({ over: color("srgb", [1.2, 0, 0]) }).changed).toHaveLength(1)
  })

  it("reads a CSS color, and says when a value is no color", () => {
    expect(written({ $type: "color", $value: "#ff0000" }).$value).toEqual({
      colorSpace: "srgb",
      components: [1, 0, 0],
      alpha: 1,
      hex: "#ff0000",
    })
    expect(written({ $type: "color", $value: "reddish" })).toBe(
      '"reddish" is not a color',
    )
  })
})

describe("other types", () => {
  const dimension = ($value: unknown) => ({ $type: "dimension", $value })
  const duration = ($value: unknown) => ({ $type: "duration", $value })
  const font = ($value: unknown) => ({ $type: "fontFamily", $value })
  const weight = ($value: unknown) => ({ $type: "fontWeight", $value })

  it("writes sizes in px", () => {
    expect(written(dimension({ value: 4, unit: "px" })).$value).toEqual({
      value: 4,
      unit: "px",
    })
    expect(written(dimension("4px")).$value).toEqual({ value: 4, unit: "px" })
    const rem = one({ t: dimension({ value: 1.1, unit: "rem" }) }, 10)
    expect(read(rem).t.$value).toEqual({ value: 11, unit: "px" })
    expect(rem.notes).toEqual([
      "Sizes in rem are written in px, at 10px to 1rem: 1 token.",
    ])
    expect(written(dimension({ value: 1, unit: "em" }))).toBe(
      '{"value":1,"unit":"em"} is not a size in px or rem',
    )
    expect(written(dimension({ value: "1", unit: "px" }))).toMatch(/not a size/)
    expect(written(dimension({ value: 1 }))).toMatch(/not a size/)
    expect(written(dimension(4))).toBe("4 is not a size in px or rem")
  })

  it("writes durations in seconds", () => {
    expect(written(duration({ value: 150, unit: "ms" })).$value).toEqual({
      value: 0.15,
      unit: "s",
    })
    expect(written(duration({ value: 2, unit: "s" })).$value.value).toBe(2)
    expect(written(duration({ value: 2, unit: "min" }))).toMatch(
      /not a duration/,
    )
  })

  it("writes numbers, strings and booleans", () => {
    expect(written(number(1.5))).toEqual(number(1.5))
    expect(written(number("1"))).toBe('"1" is not a number')
    expect(written({ $type: "string", $value: "Buy" })).toEqual({
      $type: "string",
      $value: "Buy",
    })
    expect(written({ $type: "string", $value: 1 })).toBe("1 is not a string")
    expect(written({ $type: "boolean", $value: true })).toEqual({
      $type: "number",
      $value: 1,
      $extensions: { "com.figma.type": "boolean" },
    })
    expect(written({ $type: "boolean", $value: "yes" })).toBe(
      '"yes" is not true or false',
    )
  })

  it("writes the first font of a list, and names the token", () => {
    expect(written(font("Inter"))).toEqual(font("Inter"))
    expect(written(font(["Inter"]))).toEqual(font("Inter"))
    const list = one({ sans: font(["Inter", "Arial", "sans-serif"]) })
    expect(read(list).sans).toEqual(font("Inter"))
    expect(list.changed).toEqual([
      { token: "sans", note: "the first of its 3 fonts, Inter" },
    ])
    expect(written(font([]))).toBe("[] is not a font name")
  })

  it("writes a font weight as a number", () => {
    expect(written(weight(450))).toEqual(number(450))
    const bold = one({ strong: weight("bold") })
    expect(read(bold).strong).toEqual(number(700))
    expect(bold.changed).toEqual([{ token: "strong", note: '700, for "bold"' }])
    expect(written(weight("chunky"))).toBe('"chunky" is not a font weight')
  })

  it("names a type Figma has no variable for, and a token with none", () => {
    expect(written({ $type: "cubicBezier", $value: [0, 0, 1, 1] })).toBe(
      "Figma has no variable of type cubicBezier",
    )
    expect(written({ $type: "asset", $value: "a.png" })).toBe(
      "Figma has no variable of type asset",
    )
    expect(written({ $value: 1 })).toBe("it has no $type")
  })
})

describe("aliases", () => {
  it("keeps an alias, whichever way it is written", () => {
    const result = one({
      group: { base: number(4) },
      curly: { $value: "{group.base}" },
      pointer: { $type: "number", $ref: "#/group/base" },
    })
    const file = read(result)
    expect(file.curly).toEqual(number("{group.base}"))
    expect(file.pointer).toEqual(number("{group.base}"))
    expect(result.changed).toEqual([])
  })

  it("says nothing of an alias's own value: its target carries the change", () => {
    const result = one({
      a: { $type: "fontFamily", $value: ["Inter", "Arial"] },
      b: { $type: "fontFamily", $value: "{a}" },
      c: { $type: "dimension", $value: { value: 1, unit: "rem" } },
      d: { $type: "dimension", $value: "{c}" },
    })
    expect(result.changed.map(c => c.token)).toEqual(["a"])
    expect(result.notes).toEqual([
      "Sizes in rem are written in px, at 16px to 1rem: 1 token.",
    ])
  })

  it("writes the value when the target has another type or no place in the file", () => {
    const result = one({
      plain: { $value: 4 },
      typed: number("{plain}"),
      gap: { $type: "dimension", $value: { value: 1, unit: "rem" } },
      ratio: { $type: "string", $value: "{font}" },
      font: { $type: "fontFamily", $value: "Inter" },
    })
    const file = read(result)
    expect(file.typed.$value).toBe(4)
    expect(file.ratio.$value).toBe("Inter")
    expect(result.changed).toEqual([
      { token: "typed", note: "its value, not a link to plain" },
      { token: "ratio", note: "its value, not a link to font" },
    ])
    expect(result.left).toEqual([{ token: "plain", reason: "it has no $type" }])
  })

  it("names a reference that leads nowhere, or round in a circle", () => {
    expect(
      one({
        a: number("{nope}"),
        b: number("{c}"),
        c: number("{b}"),
        d: color("srgb", ["{nope}", 0, 0]),
      }).left,
    ).toEqual([
      { token: "a", reason: "points at nope, which leads to no value" },
      { token: "b", reason: "points at c, which leads to no value" },
      { token: "c", reason: "points at b, which leads to no value" },
      { token: "d", reason: "points at nope, which leads to no value" },
    ])
  })

  it("writes a value with a reference in it out in full, and says so", () => {
    const result = one({
      red: number(0.8),
      mix: color("srgb", [{ $ref: "#/red/$value" }, 0, 0]),
    })
    expect(read(result).mix.$value.components).toEqual([0.8, 0, 0])
    expect(result.changed).toEqual([
      { token: "mix", note: "its value, with no link to the token in it" },
    ])
  })
})

describe("themes", () => {
  it("writes a file per mode, and no other when $value matches one", () => {
    const result = one({
      white: number(1),
      black: number(0),
      bg: mode("{white}", { light: "{white}", dark: "{black}" }),
      panel: number("{bg}"),
    })
    expect(result.files.map(f => f.name)).toEqual([
      "light.tokens.json",
      "dark.tokens.json",
    ])
    expect(result.files.map((_, i) => read(result, i).bg.$value)).toEqual([
      "{white}",
      "{black}",
    ])
    expect(read(result, 1).panel.$value).toBe("{bg}")
  })

  it("adds $value as its own file when no mode has the same values", () => {
    const result = one({ a: mode(1, { dark: 0 }), b: mode(1, { dim: 2 }) })
    expect(
      result.files.map((f, i) => [
        f.theme,
        read(result, i).a.$value,
        read(result, i).b.$value,
      ]),
    ).toEqual([
      ["default", 1, 1],
      ["dark", 0, 1],
      ["dim", 1, 2],
    ])
  })

  it("combines files that are themes with modes inside them", () => {
    const brand = (n: number) => ({ a: mode(n, { dark: -n }) })
    const result = out({ "acme.json": brand(1), "zeta.json": brand(2) })
    expect(result.files.map(f => f.theme)).toEqual([
      "acme",
      "acme dark",
      "zeta",
      "zeta dark",
    ])
  })

  it("gives files the modes named like them, and $value where a token has none", () => {
    const result = out({
      "dark.json": { bg: number("{kit}") },
      "dim.json": { bg: number("{kit}") },
      "light.json": { bg: number("{plain}") },
      "shared.json": { kit: mode(1, { light: 2, dark: 3 }), plain: number(4) },
    })
    expect(
      result.files.map((f, i) => [f.theme, read(result, i).kit.$value]),
    ).toEqual([
      ["dark", 3],
      ["dim", 1],
      ["light", 2],
    ])
  })

  it("combines modes with themes that are named like two of them at once", () => {
    const axis = (name: string, ...contexts: string[]) => ({
      name,
      type: "modifier",
      contexts: Object.fromEntries(contexts.map(c => [c, []])),
    })
    const kit = { a: mode(1, { dark: 2 }), b: mode(1, { small: 2 }) }
    const sets = resolverSets(
      {
        uri: "t.resolver.json",
        text: JSON.stringify({
          version: "2025.10",
          resolutionOrder: [
            { name: "kit", type: "set", sources: [kit] },
            axis("theme", "light", "dark"),
            axis("size", "small", "large"),
          ],
        }),
      },
      () => undefined,
    )
    expect(figmaExport(sets, 16).files.map(f => f.theme)).toContain(
      "dark small small",
    )
  })

  it("leaves out a token one theme lacks or gives another type", () => {
    const result = out({
      "dark.json": { a: number(1), only: number(1), b: number(1) },
      "light.json": {
        a: number(2),
        b: { $type: "string", $value: "x" },
        c: number("{gone}"),
      },
    })
    expect(Object.keys(read(result))).toEqual(["a", "$extensions"])
    expect(result.variables).toBe(1)
    expect(result.left).toEqual([
      { token: "only", reason: "not defined in light" },
      { token: "b", reason: "number in one theme, string in another" },
      { token: "c", reason: "not defined in dark" },
      {
        token: "c",
        reason: "points at gone, which leads to no value in light",
      },
    ])
  })

  it("says which theme a difference is in", () => {
    const font = ($value: unknown) => ({ f: { $type: "fontFamily", $value } })
    const result = out({
      "a.json": font(["Inter", "Arial"]),
      "b.json": font("Inter"),
    })
    expect(result.changed).toEqual([
      { token: "f", note: "the first of its 2 fonts, Inter in a" },
    ])
  })

  it("says what one theme takes from another's files", () => {
    const result = out({
      "app.dark.json": { bg: number(0) },
      "app.json": { bg: number(1), gap: number(4) },
    })
    expect(result.variables).toBe(2)
    expect(result.notes).toEqual([
      "dark takes 1 token it does not define from default.",
    ])
  })

  it("makes a theme's name one a file can have, and refuses two alike", () => {
    expect(one({ a: mode(1, { "dim/low": 0 }) }).files[1].name).toBe(
      "dim-low.tokens.json",
    )
    expect(() => one({ a: mode(1, { Dark: 0, dark: 2 }) })).toThrow(
      new ThemeSetError('Two themes would be named "dark".'),
    )
  })
})

describe("names", () => {
  it("leaves out the second of two tokens Figma gives one name", () => {
    expect(one({ "a/b": number(1), a: { b: number(2) } }).left).toEqual([
      { token: "a.b", reason: "Figma would name it a/b, as it does a/b" },
    ])
  })

  it("keeps a group's own token, which Figma names after the group", () => {
    const result = one({ a: { $root: number(1), b: number("{a.$root}") } })
    expect(read(result).a).toEqual({
      $root: number(1),
      b: number("{a.$root}"),
    })
    expect(result.left).toEqual([])
  })

  it("leaves out a token whose path runs through another's", () => {
    const reason = "its path is a token in one place and a group in another"
    expect(
      out({ "a.json": { a: number(1) }, "b.json": { a: { b: number(2) } } })
        .left,
    ).toEqual([{ token: "a.b", reason }])
    expect(
      out({ "a.json": { a: { b: number(2) } }, "b.json": { a: number(1) } })
        .left,
    ).toEqual([{ token: "a", reason }])
  })
})

describe("the report", () => {
  it("lists the files, then every token that is not as it was", () => {
    const result = one({
      a: mode(1, { dark: 0 }),
      "a-shadow": { $type: "shadow", $value: {} },
      sans: { $type: "fontFamily", $value: ["Inter", "Arial"] },
      s: { $type: "dimension", $value: { value: 1, unit: "rem" } },
    })
    expect(describeFigmaExport(result, "dist/figma")).toBe(
      `Wrote 2 files for Figma, with 3 variables in each:
  dist/figma/default.tokens.json
  dist/figma/dark.tokens.json

Sizes in rem are written in px, at 16px to 1rem: 1 token.

Left out, 1 token:
  a-shadow  Figma has no variable of type shadow

Written with a difference, 1 token:
  sans  the first of its 2 fonts, Inter

To bring them in, open Variables in Figma, create a collection and drop all the files on it at once.
`,
    )
    expect(describeFigmaExport(one({ a: number(1) }), "out", true)).toBe(
      `Would write 1 file for Figma, with 1 variable:
  out/default.tokens.json

To bring them in, open Variables in Figma, create a collection and drop the file on it.
`,
    )
  })

  it("accounts for every token of every example", () => {
    const folders = readdirSync("examples", { withFileTypes: true })
      .filter(e => e.isDirectory())
      .map(e => e.name)
    expect(folders.length).toBeGreaterThan(9)
    for (const folder of folders) {
      const files = readdirSync(`examples/${folder}`)
        .filter(f => f.endsWith(".json") && !f.includes("resolver"))
        .map(f => ({
          uri: f,
          text: readFileSync(`examples/${folder}/${f}`, "utf8"),
        }))
      const sets = fileSets(files)
      const all = new Set(sets.flatMap(s => [...s.tokens.keys()]))
      const result = figmaExport(sets, 16)
      const left = new Set(result.left.map(l => l.token))
      expect(result.variables + left.size, folder).toBe(all.size)
    }
  })
})
