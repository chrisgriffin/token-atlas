/**
 * Parse edges the main parse tests do not reach: counting tokens through
 * nested groups, an `$extends` that is not a string, and a `$ref` pointer
 * whose path runs out before it ends.
 */
import { describe, it, expect } from "vitest"
import { countTokens, parseTokens } from "../../src/core/parse"

describe("countTokens", () => {
  it("counts tokens in the group and every group under it", () => {
    const model = parseTokens(
      JSON.stringify({
        a: { $value: 1 },
        g: { b: { $value: 2 }, h: { c: { $value: 3 }, d: { $value: 4 } } },
        empty: {},
      }),
    )
    expect(countTokens(model.root)).toBe(4)
  })
})

describe("group $extends", () => {
  it("records a non-string $extends with no target", () => {
    const model = parseTokens(JSON.stringify({ g: { $extends: 5 } }))
    const g = model.root.children[0]
    expect(g.kind).toBe("group")
    expect(g.kind === "group" && g.extends).toEqual({
      via: "$extends",
      target: undefined,
    })
  })
})

describe("$ref tokens", () => {
  it("keeps a $ref whose pointer path does not exist as a token", () => {
    const model = parseTokens(
      JSON.stringify({ x: { $ref: "#/nope/deeper" }, nope: 1 }),
    )
    expect(model.root.children.map(c => [c.name, c.kind])).toEqual([
      ["x", "token"],
    ])
  })
})
