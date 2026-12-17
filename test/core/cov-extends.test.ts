/**
 * `$extends` edges the spec-example tests do not reach: hasExtends, the root
 * group extending, a local token standing where an inherited group would go,
 * a type looked up below what the target defines, and a diamond of extenders.
 */
import { describe, it, expect } from "vitest"
import { hasExtends } from "../../src/core/extends"
import { parseTokens } from "../../src/core/parse"
import { indexTokens, resolveAliases } from "../../src/core/resolve"
import type { TokenNode } from "../../src/core/types"

const model = (doc: unknown) => parseTokens(JSON.stringify(doc))

describe("hasExtends", () => {
  it("finds an $extends at any depth, and none in a plain file", () => {
    expect(hasExtends(model({ a: { $value: 1 } }).root)).toBe(false)
    expect(hasExtends(model({ g: { h: { $extends: "{a}" } } }).root)).toBe(true)
    expect(hasExtends(model({ $extends: "{a}" }).root)).toBe(true)
  })
})

describe("expandExtends edges", () => {
  it("lets the root group extend a group from another file", () => {
    const external = indexTokens(
      model({ base: { $type: "number", one: { $value: 1 } } }),
    )
    const m = model({ $extends: "{base}", own: { $value: 2 } })
    const index = resolveAliases(m, external)
    expect(index.get("one")!.inheritedFrom).toBe("base.one")
    expect(index.get("one")!.resolvedValue).toBe(1)
  })

  it("skips an inherited token whose group is a local token here", () => {
    const m = model({
      base: { x: { y: { $value: 1 } }, z: { $value: 2 } },
      theme: { $extends: "{base}", x: { $value: 3 } },
    })
    const index = resolveAliases(m)
    expect(index.has("theme.x.y")).toBe(false)
    expect(index.get("theme.x")!.value).toBe(3)
    expect(index.get("theme.z")!.inheritedFrom).toBe("base.z")
  })

  it("types a token below what the target defines from the target group", () => {
    const m = model({
      base: { $type: "number", a: { $value: 1 } },
      theme: { $extends: "{base}", sub: { t: { $value: 2 } } },
    })
    const index = resolveAliases(m)
    expect(index.get("theme.sub.t")!.resolvedType).toBe("number")
  })

  it("falls back to the inherited type when an extending group gives none", () => {
    const m = model({
      plain: { p: { $value: "1px" } },
      x: {
        $type: "dimension",
        base: { $extends: "{plain}", a: { $value: "2px" } },
      },
      theme: { $extends: "{x.base}", b: { $value: "3px" } },
    })
    const index = resolveAliases(m)
    expect(index.get("theme.b")!.resolvedType).toBe("dimension")
    expect(index.get("theme.p")!.inheritedFrom).toBe("plain.p")
  })

  it("visits a shared dependency once when looking for cycles", () => {
    const m = model({
      g: { $extends: "{t}" },
      t: { $extends: "{u}", sub: { $extends: "{u}" } },
      u: { $extends: "{w}" },
      w: { x: { $value: 1 } },
    })
    const index = resolveAliases(m)
    const errors = [] as string[]
    const visit = (n: (typeof m.root.children)[number]) => {
      if (n.kind !== "group") return
      if (n.extends?.error) errors.push(n.extends.error)
      n.children.forEach(visit)
    }
    m.root.children.forEach(visit)
    expect(errors).toEqual([])
    expect(index.get("g.x")!.inheritedFrom).toBe("w.x")
    expect(index.get("g.sub.x")!.inheritedFrom).toBe("w.x")
  })

  it("reads no type for an external target with no directly typed token", () => {
    const external = new Map<string, TokenNode>(
      indexTokens(
        model({ base: { deep: { a: { $type: "number", $value: 1 } } } }),
      ),
    )
    const m = model({ theme: { $extends: "{base}", own: { $value: 2 } } })
    const index = resolveAliases(m, external)
    expect(index.get("theme.own")!.resolvedType).toBeUndefined()
  })
})
