/**
 * A token's value in every theme at once (#155): the modes it reaches, the
 * rows a hover lists for them, and the group left out when its rows agree.
 */
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { applyEdits } from "jsonc-parser"
import { describe, expect, it } from "vitest"
import {
  computeModeEdits,
  contextTokens,
  hoverMarkdown,
  indexTokens,
  inlineModeValues,
  keysInResolver,
  modeGroup,
  parseResolver,
  parseTokens,
  themeGroup,
  type ThemeGroup,
} from "../../src/core"
import { themeResolver } from "../fixtures/resolvers"

const SET = join(__dirname, "../fixtures/architectures/09-inline-modes")
const tokensIn = (text: string) => indexTokens(parseTokens(text))
const primitives = tokensIn(
  readFileSync(join(SET, "primitives/color.json"), "utf8"),
)
const semantics = tokensIn(
  readFileSync(join(SET, "semantics/color.json"), "utf8"),
)
const lookup = (key: string) => semantics.get(key) ?? primitives.get(key)
/** A small set of its own, for what the fixture does not have. */
const small = (doc: object) => {
  const tokens = tokensIn(JSON.stringify(doc))
  return (key: string) => modeGroup(tokens.get(key)!, k => tokens.get(k))
}

describe("modeGroup (#155)", () => {
  it("has a row for each mode a token writes, with the reference and its value", () => {
    expect(modeGroup(semantics.get("color.fg.default")!, lookup)).toEqual({
      title: "Modes",
      rows: [
        {
          name: "light",
          value: "{color.neutral.900}",
          resolved: primitives.get("color.neutral.900")!.value,
        },
        {
          name: "dark",
          value: "{color.neutral.50}",
          resolved: primitives.get("color.neutral.50")!.value,
        },
      ],
    })
  })

  it("follows a reference to the modes its target writes", () => {
    const group = modeGroup(semantics.get("color.bg.page")!, lookup)!
    expect(group.rows.map(r => [r.name, r.value, r.resolved])).toEqual([
      ["light", "{color.bg.canvas}", primitives.get("color.white")!.value],
      ["dark", "{color.bg.canvas}", primitives.get("color.neutral.950")!.value],
    ])
  })

  it("is left out when every mode has the token's own value, and for a token no mode reaches", () => {
    const of = small({
      a: { $value: 1, $extensions: { mode: { light: 1, dark: 1 } } },
      b: { $value: 2 },
      loop: { $value: "{loop}" },
    })
    expect(of("a")).toBeUndefined()
    expect(of("b")).toBeUndefined()
    expect(of("loop")).toBeUndefined()
  })

  it("leaves a mode that leads nowhere without a value", () => {
    const of = small({
      a: { $value: 1, $extensions: { mode: { dark: "{gone}" } } },
    })
    expect(of("a")!.rows).toEqual([
      { name: "dark", value: "{gone}", resolved: undefined },
    ])
  })
})

describe("themeGroup (#155)", () => {
  const row = (name: string, resolved: unknown) => ({
    name,
    value: resolved,
    resolved,
  })

  it("is left out for one row, or rows that agree", () => {
    expect(themeGroup("theme", [row("light", 1)])).toBeUndefined()
    expect(
      themeGroup("theme", [row("light", [1]), row("dark", [1])]),
    ).toBeUndefined()
    expect(themeGroup("theme", [row("light", 1), row("dark", 2)])).toEqual({
      title: "theme",
      rows: [row("light", 1), row("dark", 2)],
    })
  })
})

describe("contextTokens (#155)", () => {
  it("gives every token of a context, its references followed", () => {
    const files: Record<string, string> = {
      "base.json": JSON.stringify({ gray: { $value: 1 } }),
      "light.json": JSON.stringify({ bg: { $value: "{gray}" } }),
      "dark.json": JSON.stringify({ bg: { $value: 9 } }),
    }
    const { resolver } = parseResolver(JSON.stringify(themeResolver()))
    const of = (context: string) =>
      [
        ...contextTokens(
          resolver!,
          resolver!.modifiers[0],
          context,
          f => files[f],
        ),
      ].map(([key, t]) => [key, t.resolvedValue])
    expect(of("light")).toEqual([
      ["gray", 1],
      ["bg", 1],
    ])
    expect(of("dark")).toEqual([
      ["gray", 1],
      ["bg", 9],
    ])
  })
})

describe("the hover's themes (#155)", () => {
  const card = (
    type: "color" | "shadow" | "typography",
    ...themes: ThemeGroup[]
  ) =>
    hoverMarkdown({
      name: "t",
      path: ["t"],
      type,
      value: "#000000",
      isAlias: false,
      rootPx: 16,
      themes,
    })
  const rows = (...r: ThemeGroup["rows"]): ThemeGroup => ({
    title: "theme",
    rows: r,
  })

  it("draws a row per theme: name, reference, value", () => {
    const md = card(
      "color",
      rows(
        { name: "light", value: "{white}", resolved: "#ffffff" },
        { name: "dark", value: "#0a0a0a", resolved: "#0a0a0a" },
      ),
    )
    expect(md).not.toContain(">theme</span>")
    expect(md).toMatch(/>light<.*<code>\{white\}<\/code> → .*#ffffff/)
    expect(md).toMatch(/>dark<.*background-color:#0a0a0a/)
  })

  it("titles the groups when there are several", () => {
    const group = rows({ name: "dark", value: 1, resolved: 1 })
    const md = card("color", group, { ...group, title: "density" })
    expect(md).toContain(">theme</span>")
    expect(md).toContain(">density</span>")
  })

  it("says a theme's reference is unresolved", () => {
    const md = card(
      "color",
      rows({ name: "dark", value: "{gone}", resolved: undefined }),
    )
    expect(md).toMatch(/<code>\{gone\}<\/code>&nbsp;.*>unresolved</)
  })

  it("puts a composite's parts on lines of their own", () => {
    const layer = (color: string) => ({
      color,
      offsetX: 0,
      offsetY: 0,
      blur: 0,
      spread: 0,
    })
    const shadow = card(
      "shadow",
      rows({ name: "dark", value: "{s}", resolved: layer("#112233") }),
    )
    expect(shadow).toMatch(/<code>\{s\}<\/code><br>.*0 0 0 0 #112233/)
    const type = card(
      "typography",
      rows({
        name: "dark",
        value: { fontFamily: "Inter", lineHeight: 2 },
        resolved: { fontFamily: "Inter", lineHeight: 2 },
      }),
    )
    expect(type).toMatch(
      /fontFamily<\/span>&nbsp;<code>Inter<\/code><br>.*lineHeight<\/span>&nbsp;<code>2<\/code>/,
    )
  })
})

describe("computeModeEdits (#155)", () => {
  const DOC = `{
  "bg": {
    "$value": "{white}",
    "$extensions": {
      "org.tool": { "id": 1 },
      "mode": { "light": "{white}", "dark": { "$value": "{black}" } }
    }
  },
  "fg": { "$value": "{black}", "$extensions": { "org.tool": 1 } },
  "line": { "$value": "{black}" }
}
`
  const set = (key: string, mode: string, value: unknown) =>
    applyEdits(DOC, computeModeEdits(DOC, [key], mode, value))

  it("replaces a mode's value only, in the form it is written", () => {
    expect(set("bg", "light", "{gray}")).toBe(
      DOC.replace('"light": "{white}"', '"light": "{gray}"'),
    )
    expect(set("bg", "dark", "{gray}")).toBe(
      DOC.replace('{ "$value": "{black}" } }', '{ "$value": "{gray}" } }'),
    )
  })

  it("adds a mode the token does not have, and the objects around it", () => {
    expect(set("bg", "dim", 1)).toBe(
      DOC.replace('"{black}" } }\n', '"{black}" }, "dim": 1 }\n'),
    )
    expect(set("fg", "dark", 1)).toBe(
      DOC.replace('"org.tool": 1 }', '"org.tool": 1, "mode": { "dark": 1 } }'),
    )
    expect(set("line", "dark", 1)).toBe(
      DOC.replace(
        '"line": { "$value": "{black}" }',
        '"line": { "$value": "{black}", "$extensions": { "mode": { "dark": 1 } } }',
      ),
    )
  })

  it("replaces a value that is an object without wrapping it", () => {
    const doc =
      '{ "t": { "$value": 1, "$extensions": { "mode": { "dark": { "value": 1, "unit": "px" } } } } }'
    const next = applyEdits(
      doc,
      computeModeEdits(doc, ["t"], "dark", { value: 2, unit: "px" }),
    )
    expect(JSON.parse(next).t.$extensions.mode.dark).toEqual({
      value: 2,
      unit: "px",
    })
  })
})

describe("inlineModeValues (#155)", () => {
  it("has a cell per token and mode, marking the ones that fall back", () => {
    const tokens = tokensIn(
      JSON.stringify({
        white: { $value: 1 },
        black: { $value: 0 },
        bg: { $value: "{white}", $extensions: { mode: { dark: "{black}" } } },
        page: { $value: "{bg}" },
      }),
    )
    expect(inlineModeValues(tokens, k => tokens.get(k))).toEqual({
      dark: {
        white: { value: 1, resolved: 1, fallback: true },
        black: { value: 0, resolved: 0, fallback: true },
        bg: { value: "{black}", resolved: 0, fallback: false, held: true },
        page: { value: "{bg}", resolved: 0, fallback: true },
      },
    })
  })

  it("does not count a $-prefixed key as a mode", () => {
    const tokens = tokensIn(
      '{ "t": { "$value": 1, "$extensions": { "mode": { "$note": "x" } } } }',
    )
    expect(inlineModeValues(tokens, k => tokens.get(k))).toEqual({})
  })
})

describe("keysInResolver (#155)", () => {
  it("drops the pointer of each source that lists the token's part of the file", () => {
    const { resolver } = parseResolver(
      JSON.stringify({
        ...themeResolver("./brand.json"),
        sets: {
          base: {
            sources: [
              { $ref: "./brand.json" },
              { $ref: "brand.json#/brand" },
              { $ref: "brand.json#/brand/color/bg" },
              { $ref: "brand.json#/other" },
            ],
          },
        },
      }),
    )
    expect(
      keysInResolver(resolver!, "brand.json", ["brand", "color", "bg"]),
    ).toEqual(["brand.color.bg", "color.bg"])
    expect(keysInResolver(resolver!, "light.json", ["bg"])).toEqual(["bg"])
    expect(keysInResolver(resolver!, "gone.json", ["bg"])).toEqual([])
  })
})
