import { describe, it, expect } from "vitest"
import {
  inlineSources,
  parseResolver,
  pointerTarget,
  resolutionSources,
} from "../../src/core/resolver"

/** A minimal valid document with `extra` merged over it. */
const doc = (extra: Record<string, unknown>) =>
  JSON.stringify({ version: "2025.10", resolutionOrder: [], ...extra })

const issuesOf = (text: string) =>
  parseResolver(text).issues.map(i => [i.severity, i.message, i.path])

const two = {
  a: [{ $ref: "a.json" }],
  b: [{ $ref: "b.json" }],
}

describe("parseResolver: malformed shapes", () => {
  it("rejects a document that is not an object, and resolves nothing", () => {
    expect(parseResolver("[]")).toEqual({
      issues: [
        {
          message: "A resolver document must be a JSON object.",
          severity: "error",
          path: [],
        },
      ],
    })
  })

  it("rejects sets and modifiers that are not objects, and still resolves", () => {
    const { resolver, issues } = parseResolver(doc({ sets: [], modifiers: 1 }))
    expect(resolver).toEqual({ name: undefined, steps: [], modifiers: [] })
    expect(issues.map(i => [i.message, i.path])).toEqual([
      [`"sets" must be an object.`, ["sets"]],
      [`"modifiers" must be an object.`, ["modifiers"]],
    ])
  })

  it("rejects a set that is not an object or has no sources, and sources that are not an array", () => {
    expect(
      issuesOf(doc({ sets: { s: 1, t: {}, u: { sources: "x.json" } } })),
    ).toEqual([
      ["error", `Set "s" must have a "sources" array.`, ["sets", "s"]],
      ["error", `Set "t" must have a "sources" array.`, ["sets", "t"]],
      ["error", "Sources must be an array.", ["sets", "u", "sources"]],
    ])
  })

  it("rejects a source that is not an object and a $ref that is not a string", () => {
    expect(
      issuesOf(doc({ sets: { s: { sources: [1, { $ref: 2 }] } } })),
    ).toEqual([
      [
        "error",
        "A source must be a reference object or inline tokens.",
        ["sets", "s", "sources", 0],
      ],
      [
        "error",
        `"$ref" must be a string.`,
        ["sets", "s", "sources", 1, "$ref"],
      ],
    ])
  })

  it("rejects a modifier that is not an object or has no contexts object, and drops it from the order", () => {
    const { resolver, issues } = parseResolver(
      doc({
        modifiers: { m: 1, n: { contexts: [] } },
        resolutionOrder: [{ $ref: "#/modifiers/m" }, { $ref: "#/modifiers/n" }],
      }),
    )
    expect(issues.map(i => [i.message, i.path])).toEqual([
      [`Modifier "m" must be an object.`, ["modifiers", "m"]],
      [`Modifier "n" must have a "contexts" object.`, ["modifiers", "n"]],
    ])
    expect(resolver?.steps).toEqual([])
    expect(resolver?.modifiers).toEqual([])
  })

  it("rejects a resolutionOrder item that is not an object", () => {
    expect(issuesOf(doc({ resolutionOrder: ["x", null] }))).toEqual([
      [
        "error",
        "Each item must be a reference object or an inline set or modifier.",
        ["resolutionOrder", 0],
      ],
      [
        "error",
        "Each item must be a reference object or an inline set or modifier.",
        ["resolutionOrder", 1],
      ],
    ])
  })

  it("rejects a reference to a modifier that does not exist, and adds no step", () => {
    const { resolver, issues } = parseResolver(
      doc({ resolutionOrder: [{ $ref: "#/modifiers/nope" }] }),
    )
    expect(issues.map(i => [i.message, i.path])).toEqual([
      [`No modifier named "nope".`, ["resolutionOrder", 0, "$ref"]],
    ])
    expect(resolver?.steps).toEqual([])
  })

  it("warns on and skips a resolutionOrder reference outside the document", () => {
    const { resolver, issues } = parseResolver(
      doc({ resolutionOrder: [{ $ref: "other.json" }] }),
    )
    expect(issues).toEqual([
      {
        severity: "warning",
        message:
          "A resolutionOrder reference must point into this document; it is skipped.",
        path: ["resolutionOrder", 0, "$ref"],
      },
    ])
    expect(resolver?.steps).toEqual([])
  })

  it("rejects an inline item whose type is neither set nor modifier", () => {
    expect(
      issuesOf(doc({ resolutionOrder: [{ name: "x", type: "theme" }] })),
    ).toEqual([
      [
        "error",
        `An inline item needs a "name" and a "type" of "set" or "modifier".`,
        ["resolutionOrder", 0],
      ],
    ])
  })
})

describe("parseResolver: inline modifiers", () => {
  it("reads an inline modifier as a step and a modifier of the resolver", () => {
    const { resolver, issues } = parseResolver(
      doc({
        resolutionOrder: [
          { name: "theme", type: "modifier", contexts: two, default: "b" },
        ],
      }),
    )
    expect(issues).toEqual([])
    const theme = resolver!.modifiers[0]
    expect(theme.name).toBe("theme")
    expect(theme.default).toBe("b")
    expect([...theme.contexts.keys()]).toEqual(["a", "b"])
    expect(resolver!.steps).toEqual([{ modifier: theme }])
    expect(resolutionSources(resolver!, {})).toEqual(["b.json"])
    expect(resolutionSources(resolver!, { theme: "a" })).toEqual(["a.json"])
  })

  it("drops an inline modifier with no contexts, reporting it", () => {
    const { resolver, issues } = parseResolver(
      doc({ resolutionOrder: [{ name: "theme", type: "modifier" }] }),
    )
    expect(issues.map(i => [i.message, i.path])).toEqual([
      [
        `Modifier "theme" must have a "contexts" object.`,
        ["resolutionOrder", 0],
      ],
    ])
    expect(resolver).toEqual({ name: undefined, steps: [], modifiers: [] })
  })
})

describe("resolutionSources: a modifier left without a context", () => {
  const { resolver } = parseResolver(
    doc({
      modifiers: { theme: { contexts: two } },
      resolutionOrder: [{ $ref: "#/modifiers/theme" }],
    }),
  )

  it("contributes nothing when the input names no context and there is no default", () => {
    expect(resolutionSources(resolver!, {})).toEqual([])
  })

  it("contributes nothing for a context the modifier does not have", () => {
    expect(resolutionSources(resolver!, { theme: "c" })).toEqual([])
  })
})

describe("inlineSources and pointerTarget: what is not there", () => {
  it("skips a modifier's file sources and a same-document pointer that names no object", () => {
    const text = doc({
      sets: { s: { sources: [{ $ref: "#/missing" }] } },
      modifiers: {
        theme: {
          contexts: { a: [{ $ref: "a.json" }], b: [{ color: { $value: 1 } }] },
        },
      },
      resolutionOrder: [{ $ref: "#/sets/s" }, { $ref: "#/modifiers/theme" }],
    })
    const sources = inlineSources(text)
    expect(sources.map(s => s.path)).toEqual([
      ["modifiers", "theme", "contexts", "b", 0],
    ])
    expect(JSON.parse(sources[0].text)).toEqual({ color: { $value: 1 } })
  })

  it("is undefined for an empty document", () => {
    expect(pointerTarget("", "/a")).toBeUndefined()
  })
})
