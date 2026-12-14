import { describe, expect, it } from "vitest"
import {
  col,
  dim,
  gradientCss,
  shadowCss,
  summarize,
} from "../../src/webview/lib/css"
import { defaultValueFor } from "../../src/webview/lib/defaults"
import { parseInline } from "../../src/webview/lib/inline"
import type { EditorSettings } from "../../src/shared/protocol"

/**
 * The fallbacks of the value → text helpers: what a table cell or preview
 * shows when a value is missing a part, or is not the shape its type wants.
 */

const black = { colorSpace: "srgb", components: [0, 0, 0] }

describe("dim", () => {
  it("reads a bare number as px, scaled", () => {
    expect(dim(4)).toBe("4px")
    expect(dim(4, 2)).toBe("8px")
  })

  it("defaults a unitless { value } to px", () => {
    expect(dim({ value: 2 })).toBe("2px")
  })
})

describe("col", () => {
  it("is transparent for something that is not a colour", () => {
    expect(col("not a colour")).toBe("transparent")
  })
})

describe("shadowCss", () => {
  it("writes every layer of an array, inset ones marked", () => {
    expect(
      shadowCss([
        {
          inset: true,
          offsetX: { value: 1, unit: "px" },
          offsetY: { value: 2, unit: "px" },
          blur: { value: 3, unit: "px" },
          spread: { value: 4, unit: "px" },
          color: black,
        },
        {},
      ]),
    ).toBe("inset 1px 2px 3px 4px #000000, 0 0 0 0 transparent")
  })
})

describe("gradientCss", () => {
  it("leaves out the position of a stop that has none", () => {
    expect(gradientCss([{ color: black }, { color: black, position: 1 }])).toBe(
      "linear-gradient(90deg, #000000, #000000 100%)",
    )
  })
})

describe("summarize fallbacks", () => {
  it("is empty for no value", () => {
    expect(summarize(undefined, "color")).toBe("")
    expect(summarize(null, "color")).toBe("")
  })

  it("prints a value that is not its type's shape as text, never [object Object]", () => {
    expect(summarize({ bad: 1 }, "color")).toBe('{"bad":1}')
    expect(summarize("16px", "dimension")).toBe("16px")
    expect(summarize({ bad: 1 }, "duration")).toBe('{"bad":1}')
    expect(summarize("ease", "cubicBezier")).toBe('"ease"')
  })

  it("writes a font family stack and nothing for a family that is not text", () => {
    expect(summarize(["Inter", "sans-serif"], "fontFamily")).toBe(
      "Inter, sans-serif",
    )
    expect(summarize(3, "fontFamily")).toBe("")
  })

  it("leaves out a typography line height that is not a number", () => {
    expect(
      summarize(
        { fontFamily: "Inter", fontSize: 16, lineHeight: "tall" },
        "typography",
      ),
    ).toBe("Inter 16px")
  })

  it("writes only the border parts that are there", () => {
    expect(summarize({}, "border")).toBe("")
    expect(
      summarize({ style: 3, width: { value: 1, unit: "px" } }, "border"),
    ).toBe("1px")
  })

  it("marks a gradient stop with no colour, and is empty for a non-list", () => {
    expect(summarize([{ color: black }, { color: "nope" }], "gradient")).toBe(
      "#000000 → ?",
    )
    expect(summarize({}, "gradient")).toBe("")
  })

  it("leaves out a transition's delay when it has none", () => {
    expect(
      summarize(
        { duration: { value: 200, unit: "ms" }, timingFunction: [0, 0, 1, 1] },
        "transition",
      ),
    ).toBe("200ms cubic-bezier(0, 0, 1, 1)")
  })

  it("calls an object stroke style custom", () => {
    expect(summarize({ dashArray: [], lineCap: "round" }, "strokeStyle")).toBe(
      "custom",
    )
  })
})

describe("defaultValueFor in rem", () => {
  it("keeps the px number when the root font size is not positive", () => {
    const s: EditorSettings = {
      rootFontSize: 0,
      defaultColorSpace: "srgb",
      defaultDimensionUnit: "rem",
      contrastTarget: "AA",
      modeView: "single",
    }
    expect(defaultValueFor("dimension", s)).toEqual({ value: 16, unit: "rem" })
  })
})

describe("parseInline fallbacks", () => {
  it("refuses blank text", () => {
    expect(parseInline("   ", "number", 1)).toBeUndefined()
  })

  it("reads a weight keyword, and refuses a word that is not one", () => {
    expect(parseInline("bold", "fontWeight", 400)).toBe("bold")
    expect(parseInline("heavyish", "fontWeight", 400)).toBeUndefined()
  })

  it("refuses a cubic Bézier the pattern cannot read at all", () => {
    expect(parseInline("(", "cubicBezier", undefined)).toBeUndefined()
  })
})
