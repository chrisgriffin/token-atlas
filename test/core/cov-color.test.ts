import { describe, it, expect } from "vitest"
import {
  buildFromComponents,
  buildFromHex,
  cssColorStrings,
  fromCssColor,
  fromRgba01,
  rgba01ToHex,
  toHex,
  toRgba01,
  wcagContrast,
} from "../../src/core/color"

// `calc(NaN)` as an alpha parses, but colorjs then fails to serialize it.
const UNPRINTABLE = "rgb(0 0 0 / calc(NaN))"

describe("color edge cases", () => {
  it("reads a colorSpace DTCG does not name as sRGB", () => {
    expect(toHex({ colorSpace: "nope", components: [1, 0, 0] })).toBe("#ff0000")
    expect(buildFromComponents("nope", [1, 0, 0])).toEqual({
      colorSpace: "nope",
      components: [1, 0, 0],
      hex: "#ff0000",
    })
  })

  it("gives no color for a colorSpace that names an Object member", () => {
    expect(toHex({ colorSpace: "constructor", components: [1, 0, 0] })).toBe(
      null,
    )
    expect(buildFromComponents("constructor", [1, 0, 0], 0.5)).toBeNull()
    expect(fromRgba01({ r: 1, g: 0, b: 0, a: 1 }, "__proto__")).toBeNull()
  })

  it("returns null when colorjs parses a color it cannot then print", () => {
    expect(toHex(UNPRINTABLE)).toBeNull()
    expect(toRgba01(UNPRINTABLE)).toBeNull()
    expect(cssColorStrings(UNPRINTABLE)).toBeNull()
  })

  it("reads `none` channels and a `none` alpha as zero", () => {
    expect(toRgba01("rgb(none none none / none)")).toEqual({
      r: 0,
      g: 0,
      b: 0,
      a: 0,
    })
    // colorjs keeps a `none` alpha as NaN, which clamps to 0.
    expect(toRgba01("rgb(0 0 0 / none)")).toEqual({ r: 0, g: 0, b: 0, a: 0 })
    expect(cssColorStrings("rgb(none none none / none)")).toEqual({
      hex: "#000000",
      rgb: "rgb(0 0 0)",
      hsl: "hsl(0 0% 0%)",
      hwb: "hwb(0 0% 100%)",
      oklch: "oklch(0% 0 0)",
    })
    expect(fromCssColor("rgb(255 0 0 / none)")).toEqual({
      colorSpace: "srgb",
      alpha: 0,
      components: [1, 0, 0],
      hex: "#ff0000",
    })
  })

  it("prints a NaN channel or lightness in CSS strings as 0", () => {
    expect(cssColorStrings("color(hsl 1e400 0 1e400)")).toEqual({
      hex: "#NaNNaNNaN",
      rgb: "rgb(0 0 0)",
      hsl: "hsl(0 0% 0%)",
      hwb: "hwb(0 0% 100%)",
      oklch: "oklch(0% 0 0)",
    })
    expect(cssColorStrings("color(lab 0 0 1e400)")).toEqual({
      hex: "#NaNNaNNaN",
      rgb: "rgb(0 0 0)",
      hsl: "hsl(0 0% 0%)",
      hwb: "hwb(0 0% 100%)",
      oklch: "oklch(0% 0 0)",
    })
  })

  it("has no CSS strings for a value that is not a color", () => {
    expect(cssColorStrings("nope")).toBeNull()
  })

  it("drops an achromatic hue to 0 when building in a polar space", () => {
    expect(buildFromHex("#808080", "hsl")).toEqual({
      colorSpace: "hsl",
      components: [0, 0, 50.1961],
      hex: "#808080",
    })
  })

  it("keeps a CSS color in a colorjs-only space as sRGB", () => {
    expect(fromCssColor("color(--hsv 0 0 0)")).toEqual({
      colorSpace: "srgb",
      components: [0, 0, 0],
      hex: "#000000",
    })
  })

  it("returns null for a hex that is not a color", () => {
    expect(buildFromHex("nope", "srgb")).toBeNull()
  })

  it("builds from components with no alpha as opaque", () => {
    expect(buildFromComponents("srgb", [0, 0, 1])).toEqual({
      colorSpace: "srgb",
      components: [0, 0, 1],
      hex: "#0000ff",
    })
  })

  it("prints RGBA with a NaN channel as colorjs does", () => {
    expect(rgba01ToHex({ r: NaN, g: 0, b: 0, a: 1 })).toBe("#NaN0000")
  })

  it("treats a mistyped channel of a translucent color as 0 in contrast", () => {
    expect(wcagContrast("rgb(1O% 0% 0% / 0.5)", "#ffffff")).toBe(
      wcagContrast("rgb(0 0 0 / 0.5)", "#ffffff"),
    )
  })

  it("treats a `none` alpha as opaque and a `none` channel as 0 in contrast", () => {
    expect(wcagContrast("rgb(0 0 0 / none)", "#ffffff")).toBe(21)
    expect(wcagContrast("rgb(none 0 0 / 0.5)", "#ffffff")).toBe(
      wcagContrast("rgb(0 0 0 / 0.5)", "#ffffff"),
    )
  })
})
