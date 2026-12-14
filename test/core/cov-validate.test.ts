import { describe, it, expect } from "vitest"
import { parseTokens } from "../../src/core/parse"
import { indexTokens, resolveAliases } from "../../src/core/resolve"
import { deprecation, tokenReferences, validate } from "../../src/core/validate"
import type { TokenNode } from "../../src/core/types"

function issuesFor(doc: Record<string, unknown>) {
  const model = parseTokens(JSON.stringify(doc))
  resolveAliases(model)
  return validate(model).issues
}
const messages = (doc: Record<string, unknown>) =>
  issuesFor(doc).map(i => i.message)

describe("validate: names and deprecation on the file itself", () => {
  it("flags a name holding a character the spec forbids", () => {
    const issues = issuesFor({ "a{b": { $type: "number", $value: 1 } })
    expect(issues).toContainEqual({
      severity: "error",
      path: ["a{b"],
      message: `Invalid name "a{b": names may not contain "{", "}", or ".".`,
    })
  })

  it("names the file when its root's replacement does not resolve", () => {
    expect(
      issuesFor({
        $deprecated: "Use {nowhere.token}",
        a: { $type: "number", $value: 1 },
      }),
    ).toContainEqual({
      severity: "warning",
      path: ["$deprecated"],
      message:
        "This file is deprecated in favour of {nowhere.token}, which does not resolve.",
    })
  })
})

describe("validate: an alias chain that ends at an unresolved token elsewhere", () => {
  it("reports it as a cycle when the external token it reaches has no resolved value", () => {
    const model = parseTokens(JSON.stringify({ a: { $value: "{b}" } }))
    resolveAliases(model)
    const external = indexTokens(
      parseTokens(JSON.stringify({ b: { $type: "number", $value: 1 } })),
    )
    expect(validate(model, external).issues).toEqual([
      {
        severity: "error",
        path: ["a"],
        message: "Reference cycle detected starting at {b}",
      },
    ])
  })
})

describe("validate: $value shapes", () => {
  it("describes a null value as null", () => {
    expect(messages({ n: { $type: "number", $value: null } })).toContain(
      "number $value must be a number (DTCG 2025.10); got null.",
    )
  })

  it("describes a member that is neither a string nor a number by its kind", () => {
    expect(
      messages({
        s: {
          $type: "strokeStyle",
          $value: { dashArray: [], lineCap: true },
        },
      }),
    ).toEqual([
      `strokeStyle $value.lineCap must be "round", "butt" or "square" (DTCG 2025.10); got a boolean.`,
    ])
  })

  it("accepts a reference for a strokeStyle's dashArray and rejects one that is not an array", () => {
    expect(
      messages({
        d: { $type: "dimension", $value: { value: 1, unit: "px" } },
        s: {
          $type: "strokeStyle",
          $value: { dashArray: "{d}", lineCap: "round" },
        },
        t: {
          $type: "strokeStyle",
          $value: { dashArray: 4, lineCap: "round" },
        },
      }),
    ).toEqual([
      "strokeStyle $value.dashArray must be an array of dimensions (DTCG 2025.10); got 4.",
    ])
  })

  it("rejects a gradient that is not an array of stops", () => {
    expect(messages({ g: { $type: "gradient", $value: {} } })).toEqual([
      "gradient $value must be an array of { color, position } stops (DTCG 2025.10); got a object.",
    ])
  })

  it("names several members the spec does not define", () => {
    expect(
      messages({
        t: {
          $type: "transition",
          $value: {
            duration: { value: 1, unit: "ms" },
            delay: { value: 0, unit: "ms" },
            timingFunction: [0, 0, 1, 1],
            ease: 1,
            speed: 2,
          },
        },
      }),
    ).toEqual([
      "transition $value has members the spec does not define: ease, speed (DTCG 2025.10).",
    ])
  })

  it("describes an array value, and an array member, by their kind", () => {
    expect(
      messages({
        a: { $type: "dimension", $value: [1, "px"] },
        b: { $type: "dimension", $value: { value: [1], unit: "px" } },
      }),
    ).toEqual([
      "dimension $value must be an object { value, unit } (DTCG 2025.10); got an array.",
      "dimension $value must be an object { value, unit } (DTCG 2025.10); got an object with value a array (expected number).",
    ])
  })
})

describe("deprecation", () => {
  it("is true for an empty reason", () => {
    const token = { deprecated: "" } as TokenNode
    expect(deprecation(token)).toBe(true)
  })
})

describe("tokenReferences", () => {
  it("skips a $ref that is not a JSON pointer", () => {
    const model = parseTokens(
      JSON.stringify({
        a: { $type: "number", $value: { $ref: "not a pointer" } },
        b: { $type: "number", $value: 1 },
        c: { $type: "number", $value: { $ref: "#/b/$value" } },
      }),
    )
    resolveAliases(model)
    expect(tokenReferences(model).map(r => [r.reference, r.path])).toEqual([
      ["b", ["c", "$value", "$ref"]],
    ])
  })
})
