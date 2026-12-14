/**
 * Format-preserving write edges the main serialize tests do not reach: empty
 * or malformed text, paths that name nothing, caller-supplied formatting
 * without every option, and references a rename leaves alone.
 */
import { describe, it, expect } from "vitest"
import { applyEdits } from "jsonc-parser"
import {
  InvalidNameError,
  computeAddEdits,
  computeAliasRenameEdits,
  computeDeleteEdits,
  computeDeprecateEdits,
  computeReferenceRenameEdits,
  computeRenameEdits,
  computeReorderEdits,
  computeReplacementRenameEdits,
  computeRetargetEdits,
  computeSetEdits,
  computeSwapEdits,
  deprecatedValue,
  inline,
} from "../../src/core/serialize"

describe("computeSetEdits", () => {
  it("removing a property that is not there is no edit", () => {
    expect(
      computeSetEdits(`{"a": {"$value": 1}}`, ["a"], "$type", undefined),
    ).toEqual([])
  })
})

describe("computeAddEdits with partial formatting options", () => {
  const text = `{\n  "a": {\n    "x": 1\n  }\n}`
  it("defaults to two spaces and LF when the options leave them out", () => {
    const out = applyEdits(
      text,
      computeAddEdits(text, ["a"], "y", { b: 1 }, {}),
    )
    expect(out).toBe(
      `{\n  "a": {\n    "x": 1,\n    "y": {\n      "b": 1\n    }\n  }\n}`,
    )
  })
})

describe("computeDeleteEdits", () => {
  it("passes jsonc's error through when the parent is not an object", () => {
    expect(() => computeDeleteEdits(`{"a": 1}`, ["a", "b"])).toThrow(
      "Can not add index to parent of type number",
    )
  })
})

describe("inline", () => {
  it("writes an empty object as {}", () => {
    expect(inline({})).toBe("{}")
    expect(inline({ a: {} })).toBe(`{ "a": {} }`)
  })
})

describe("computeRenameEdits", () => {
  it("is no edit for empty text or a path that names nothing", () => {
    expect(computeRenameEdits("", ["a"], "b")).toEqual([])
    expect(computeRenameEdits(`{"a": {"$value": 1}}`, ["z"], "b")).toEqual([])
  })

  it("leaves a $ref or $extends that names something else", () => {
    const text = `{"a": {"$value": 1}, "b": {"$ref": "#/c/$value"}, "g": {"$extends": "{h}"}}`
    expect(computeRenameEdits(text, ["a"], "z")).toEqual([
      { offset: 1, length: 3, content: `"z"` },
    ])
  })

  it("walks past a property with no value in malformed text", () => {
    const text = `{"a": {"$value": 1}, "b": {"x"}, "c": {"$value": "{a}"}}`
    const out = applyEdits(text, computeRenameEdits(text, ["a"], "z"))
    expect(out).toBe(`{"z": {"$value": 1}, "b": {"x"}, "c": {"$value": "{z}"}}`)
  })
})

describe("computeReferenceRenameEdits", () => {
  it("is no edit for empty text", () => {
    expect(computeReferenceRenameEdits("", "a", "b")).toEqual([])
  })
})

describe("computeAliasRenameEdits", () => {
  it("refuses an invalid name", () => {
    expect(() => computeAliasRenameEdits(`{}`, ["a"], "$bad")).toThrow(
      InvalidNameError,
    )
    expect(() => computeAliasRenameEdits(`{}`, ["a"], "")).toThrow(
      InvalidNameError,
    )
  })

  it("is no edit for empty text or a path that names nothing", () => {
    expect(computeAliasRenameEdits("", ["a"], "b")).toEqual([])
    expect(computeAliasRenameEdits(`{"a": 1}`, ["z"], "b")).toEqual([])
  })

  it("renames an empty group without leaving an alias", () => {
    const text = `{"g": {}, "h": {"$value": 1}}`
    expect(applyEdits(text, computeAliasRenameEdits(text, ["g"], "k"))).toBe(
      `{"k": {}, "h": {"$value": 1}}`,
    )
  })

  it("indents a group alias with tabs, and LF, when the options say so", () => {
    const text = `{\n\t"g": {\n\t\t"a": { "$value": 1 }\n\t}\n}`
    const out = applyEdits(
      text,
      computeAliasRenameEdits(text, ["g"], "k", undefined, {
        insertSpaces: false,
      }),
    )
    expect(out).toBe(
      `{\n\t"k": {\n\t\t"a": { "$value": 1 }\n\t},\n\t"g": {\n\t\t"a": { "$value": "{k.a}", "$deprecated": "Renamed; use {k.a} instead" }\n\t}\n}`,
    )
  })

  it("indents with two spaces when the options name no tab size", () => {
    const text = `{\n  "g": {\n    "a": { "$value": 1 }\n  }\n}`
    const out = applyEdits(
      text,
      computeAliasRenameEdits(text, ["g"], "k", undefined, {}),
    )
    expect(out).toBe(
      `{\n  "k": {\n    "a": { "$value": 1 }\n  },\n  "g": {\n    "a": { "$value": "{k.a}", "$deprecated": "Renamed; use {k.a} instead" }\n  }\n}`,
    )
  })
})

describe("computeReplacementRenameEdits", () => {
  it("is no edit for empty text", () => {
    expect(computeReplacementRenameEdits("", "a", "b")).toEqual([])
  })

  it("leaves a replacement that already names where it would move to", () => {
    const text = `{"x": {"$value": 1, "$deprecated": "use {a} instead"}}`
    expect(computeReplacementRenameEdits(text, "a", "a")).toEqual([])
  })
})

describe("deprecatedValue", () => {
  it("joins the reason around a use-phrase taken out of its middle", () => {
    expect(deprecatedValue("Old; use {a.b} instead; see docs", "")).toBe(
      "Old; see docs",
    )
  })
})

describe("computeDeprecateEdits", () => {
  it("ends the added line with LF when the options name no line ending", () => {
    const text = `{\n  "a": {\n    "$value": 1\n  }\n}`
    const out = applyEdits(
      text,
      computeDeprecateEdits(text, ["a"], "", undefined, {}),
    )
    expect(out).toBe(
      `{\n  "a": {\n    "$deprecated": true,\n    "$value": 1\n  }\n}`,
    )
  })
})

describe("computeRetargetEdits", () => {
  it("is no edit when the string names another token", () => {
    const text = `{"a": {"$value": "{b}"}}`
    expect(computeRetargetEdits(text, ["a", "$value"], "c", "d")).toEqual([])
  })
})

describe("computeSwapEdits", () => {
  it("swaps two members of the root object", () => {
    const text = `{"a": 1, "b": 2}`
    expect(applyEdits(text, computeSwapEdits(text, [], "a", "b"))).toBe(
      `{"b": 2, "a": 1}`,
    )
  })

  it("is no edit for empty text, a non-object parent or a missing key", () => {
    expect(computeSwapEdits("", [], "a", "b")).toEqual([])
    expect(computeSwapEdits(`{"g": 1}`, ["g"], "a", "b")).toEqual([])
    expect(computeSwapEdits(`{"g": {}}`, ["z"], "a", "b")).toEqual([])
    expect(computeSwapEdits(`{"a": 1}`, [], "a", "b")).toEqual([])
  })
})

describe("computeReorderEdits", () => {
  it("reorders the members of the root object", () => {
    const text = `{"a": 1, "b": 2}`
    expect(applyEdits(text, computeReorderEdits(text, [], ["b", "a"]))).toBe(
      `{"b": 2, "a": 1}`,
    )
  })

  it("is no edit for empty text or a non-object parent", () => {
    expect(computeReorderEdits("", [], [])).toEqual([])
    expect(computeReorderEdits(`{"g": 1}`, ["g"], [])).toEqual([])
    expect(computeReorderEdits(`{"g": {}}`, ["z"], [])).toEqual([])
  })
})
