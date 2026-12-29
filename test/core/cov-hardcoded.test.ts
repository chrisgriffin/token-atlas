/**
 * The edges of hard-coded value matching the main suite does not reach:
 * selectors with a colon in them, `none` color channels, colors and
 * dimensions that never enter the index, and an unparseable color literal.
 */
import { describe, expect, it } from "vitest"
import {
  findLiterals,
  indexTokenValues,
  matchingTokens,
} from "../../src/core/hardcoded"
import type { TokenNode } from "../../src/core/types"

const token = (
  path: string,
  fields: Partial<TokenNode>,
): [string, TokenNode] => [
  path,
  { kind: "token", name: path, path: path.split("."), ...fields } as TokenNode,
]

describe("findLiterals: selectors with a colon", () => {
  it("skips an id in a CSS selector whose pseudo-class puts a colon before it", () => {
    expect(
      findLiterals("a:not(#abc) { color: #2563eb; }").map(l => l.text),
    ).toEqual(["#2563eb"])
  })

  it("skips the same selector in Sass's indented syntax", () => {
    const sass = ["a:not(#abc)", "  color: #2563eb"].join("\n")
    expect(findLiterals(sass, "sass").map(l => l.text)).toEqual(["#2563eb"])
  })
})

describe("indexTokenValues", () => {
  it("reads a token's own type and value when it has no resolved ones", () => {
    const index = indexTokenValues([
      token("c", {
        type: "color",
        value: { colorSpace: "srgb", components: [1, 0, 0] },
      }),
      token("d", { type: "dimension", value: { value: 2, unit: "rem" } }),
    ])
    expect(index).toEqual({
      colors: [{ key: "c", srgb: [1, 0, 0], alpha: 1 }],
      dimensions: [{ key: "d", px: 32 }],
      rootPx: 16,
    })
  })

  it("reads a `none` channel as 0 and a `none` alpha as opaque", () => {
    const index = indexTokenValues([
      token("c", { type: "color", value: "rgb(none 0 0 / none)" }),
    ])
    expect(index.colors).toEqual([{ key: "c", srgb: [0, 0, 0], alpha: 1 }])
  })

  it("reads a channel too large to be a number as 0", () => {
    const index = indexTokenValues([
      token("c", { type: "color", value: "color(srgb 1e400 0 1)" }),
    ])
    expect(index.colors).toEqual([{ key: "c", srgb: [0, 0, 1], alpha: 1 }])
  })

  it("leaves out what is no color, no px/rem dimension, or another type", () => {
    const index = indexTokenValues([
      token("badColor", { type: "color", value: "notacolor" }),
      token("alias", { type: "dimension", value: "{space.sm}" }),
      token("noNumber", {
        type: "dimension",
        value: { value: "8", unit: "px" },
      }),
      token("em", { type: "dimension", value: { value: 1, unit: "em" } }),
      token("ms", { type: "duration", value: { value: 1, unit: "ms" } }),
    ])
    expect(index).toEqual({ colors: [], dimensions: [], rootPx: 16 })
  })
})

describe("matchingTokens", () => {
  it("matches nothing for a color function colorjs cannot parse", () => {
    const [literal] = findLiterals(".a { color: rgb(nope); }")
    expect(literal.text).toBe("rgb(nope)")
    const index = indexTokenValues([
      token("c", { type: "color", value: "#000000" }),
    ])
    expect(matchingTokens(literal, index)).toEqual([])
  })
})
