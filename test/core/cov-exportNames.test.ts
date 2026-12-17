import { describe, it, expect } from "vitest"
import {
  findTokenForIdentifier,
  learnPrefix,
  renameInIdentifier,
  retargetIdentifier,
  tokenUsages,
} from "../../src/core/exportNames"

describe("tokenMatcher keys", () => {
  it("keeps the first of two keys that normalize alike, and skips an empty one", () => {
    expect(findTokenForIdentifier("--a-b", ["$", "a.b", "aB"])).toBe("a.b")
    expect(findTokenForIdentifier("--x", ["$"])).toBeUndefined()
  })
})

describe("tokenUsages order", () => {
  it("orders two uses on one line by column", () => {
    const text = "a { color: var(--b); background: var(--a); }"
    expect(tokenUsages(text, ["a", "b"], k => k, "css")).toEqual([
      { line: 0, character: 15, length: 3, value: "b" },
      { line: 0, character: 37, length: 3, value: "a" },
    ])
  })
})

describe("learnPrefix edges", () => {
  it("reads only the first 200 names", () => {
    const filler = Array.from({ length: 200 }, (_, i) => `--x${i}`).join(" ")
    expect(learnPrefix(`${filler} --ds-a`, "--", ["a"])).toBe("")
    expect(learnPrefix(`--x0 --ds-a`, "--", ["a"])).toBe("ds-")
  })

  it("learns nothing from a name that matches but is not the key's kebab", () => {
    expect(learnPrefix("--colorBrand", "--", ["color.brand"])).toBe("")
  })
})

describe("retargetIdentifier edges", () => {
  it("finds no key start inside a run of capitals at the end", () => {
    expect(retargetIdentifier("AB", "b", "c")).toBeUndefined()
  })

  it("gives nothing for a target with no letters or digits", () => {
    expect(retargetIdentifier("--a", "a", "$$")).toBeUndefined()
  })

  it("keeps lower-case snake_case", () => {
    expect(
      retargetIdentifier("color_brand", "color.brand", "color.accent"),
    ).toBe("color_accent")
  })

  it("camel-cases a dotted segment that is not a JS name", () => {
    expect(
      retargetIdentifier("tokens.color.brand", "color.brand", "color.brand-2"),
    ).toBe("tokens.color.brand2")
  })
})

describe("renameInIdentifier edges", () => {
  it("steps over a key segment with no letters or digits", () => {
    expect(
      renameInIdentifier("--color-brand", "color.-.brand", 2, "tint"),
    ).toEqual({ start: 8, end: 13, text: "tint" })
  })

  it("spans a segment whose name has its own separator", () => {
    expect(
      renameInIdentifier("--brand-primary", "brand-primary", 0, "accent"),
    ).toEqual({ start: 2, end: 15, text: "accent" })
  })

  it("gives nothing for a depth past the key", () => {
    expect(renameInIdentifier("--a", "a", 5, "b")).toBeUndefined()
  })

  it("gives nothing for a new name with no letters or digits", () => {
    expect(renameInIdentifier("--a", "a", 0, "--")).toBeUndefined()
  })

  it("camel-cases a lower-case segment at the very start", () => {
    expect(
      renameInIdentifier("colorBrand", "color.brand", 0, "tint-hue"),
    ).toEqual({ start: 0, end: 5, text: "tintHue" })
  })
})
