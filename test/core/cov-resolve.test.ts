/**
 * The edges of alias resolution the main resolve tests do not reach: a
 * reference walk that meets a cycle or a dangling key, a chain whose type
 * comes from an intermediate alias's group, and every `$ref` sub-path shape.
 */
import { describe, it, expect } from "vitest"
import { parseTokens } from "../../src/core/parse"
import {
  indexTokens,
  referencesReach,
  resolveAliases,
  resolveValue,
} from "../../src/core/resolve"

const lookupFor = (doc: unknown) => {
  const index = indexTokens(parseTokens(JSON.stringify(doc)))
  return (key: string) => index.get(key)
}

describe("referencesReach", () => {
  it("ends a cycle that does not pass through the target", () => {
    const lookup = lookupFor({
      a: { $value: "{b}" },
      b: { $value: "{a}" },
      c: { $value: 1 },
    })
    expect(referencesReach(lookup, "a", "c")).toBe(false)
    expect(referencesReach(lookup, "a", "b")).toBe(true)
  })

  it("stops at a reference to a token that does not exist", () => {
    const lookup = lookupFor({ a: { $value: "{missing}" } })
    expect(referencesReach(lookup, "a", "z")).toBe(false)
  })
})

describe("resolveAliases type along a chain", () => {
  it("takes an intermediate alias's group type when the end has none", () => {
    const model = parseTokens(
      JSON.stringify({
        g: { $type: "color", b: { $value: "{plain}" } },
        plain: { $value: "#fff" },
        a: { $value: "{g.b}" },
      }),
    )
    const index = resolveAliases(model)
    expect(index.get("a")!.resolvedValue).toBe("#fff")
    expect(index.get("a")!.resolvedType).toBe("color")
  })
})

describe("resolveValue with $ref sub-paths", () => {
  const lookup = lookupFor({
    c: {
      $type: "color",
      $value: { colorSpace: "srgb", components: [0.1, 0.2, 0.3] },
    },
    s: { $type: "number", $value: 4 },
  })
  const ref = (p: string) => ({ $ref: p })

  it("reads the whole value for a pointer to the token itself", () => {
    expect(resolveValue(ref("#/s"), lookup)).toBe(4)
  })

  it("reads the token's $type", () => {
    expect(resolveValue(ref("#/c/$type"), lookup)).toBe("color")
  })

  it("keeps a pointer past $type, or to another $ member, unresolved", () => {
    expect(resolveValue(ref("#/c/$type/x"), lookup)).toEqual(ref("#/c/$type/x"))
    expect(resolveValue(ref("#/c/$description"), lookup)).toEqual(
      ref("#/c/$description"),
    )
  })

  it("indexes into the value, an array by number only", () => {
    expect(resolveValue(ref("#/c/$value/components/1"), lookup)).toBe(0.2)
    expect(resolveValue(ref("#/c/$value/colorSpace"), lookup)).toBe("srgb")
    expect(resolveValue(ref("#/c/$value/components/x"), lookup)).toEqual(
      ref("#/c/$value/components/x"),
    )
  })

  it("keeps a pointer into a primitive value unresolved", () => {
    expect(resolveValue(ref("#/s/$value/0"), lookup)).toEqual(
      ref("#/s/$value/0"),
    )
  })
})
