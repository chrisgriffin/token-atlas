import { describe, it, expect } from "vitest"
import { contextValues } from "../../src/core/modes"
import { parseResolver } from "../../src/core/resolver"

const { resolver } = parseResolver(
  JSON.stringify({
    version: "2025.10",
    sets: {
      base: {
        sources: [{ $ref: "missing.json" }, { $ref: "base.json#/nope" }],
      },
    },
    modifiers: {
      theme: {
        contexts: {
          light: [{ $ref: "light.json" }],
          dark: [{ $ref: "dark.json" }],
        },
      },
    },
    resolutionOrder: [{ $ref: "#/sets/base" }, { $ref: "#/modifiers/theme" }],
  }),
)
const theme = resolver!.modifiers[0]
const files: Record<string, string> = {
  "base.json": JSON.stringify({ color: { $type: "color", a: { $value: 1 } } }),
  "light.json": JSON.stringify({ size: { $type: "number", $value: 1 } }),
}
const read = (file: string) => files[file]

describe("contextValues: sources it cannot read", () => {
  it("skips a file `read` does not have and a pointer that names nothing", () => {
    expect(contextValues(resolver!, theme, "light", read, ["size"])).toEqual({
      size: {
        value: 1,
        resolved: 1,
        type: "number",
        file: "light.json",
        held: true,
      },
    })
  })

  it("gives a context the modifier does not have no file to write", () => {
    expect(contextValues(resolver!, theme, "sepia", read, ["size"])).toEqual({
      size: { value: undefined, resolved: undefined, file: undefined },
    })
  })
})
