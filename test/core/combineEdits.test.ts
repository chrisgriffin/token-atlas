import { applyEdits } from "jsonc-parser"
import { describe, expect, it } from "vitest"
import {
  combineEdits,
  computeDeleteEdits,
  computeDeprecateEdits,
  computeSetEdits,
  type Edit,
} from "../../src/core"

const TEXT = `{
  "color": {
    "$type": "color",
    "red": { "$value": "#f00" }, // brand
    "green": {
      "$value": "#0f0"
    },
    "blue": { "$value": "#00f" }
  },
  "space": {
    "sm": { "$value": 0 }
  }
}
`

type Step = (text: string) => Edit[]
const del =
  (...path: string[]): Step =>
  text =>
    computeDeleteEdits(text, path)
const retype =
  (type: string | undefined, ...path: string[]): Step =>
  text =>
    computeSetEdits(text, path, "$type", type)

/** The steps made one at a time, which the combined set must spell. */
const oneByOne = (text: string, steps: Step[]) =>
  steps.reduce((was, step) => applyEdits(was, step(was)), text)

/** What the edits leave of the original, for "touches nothing else". */
const kept = (text: string, edits: Edit[]) =>
  text.length - edits.reduce((sum, e) => sum + e.length, 0)

describe("combineEdits", () => {
  it.each<[string, Step[]]>([
    ["one edit", [del("color", "red")]],
    ["neighbors", [del("color", "red"), del("color", "green")]],
    ["the last two", [del("color", "green"), del("color", "blue")]],
    [
      "the last two, from the end",
      [del("color", "blue"), del("color", "green")],
    ],
    [
      "a whole group",
      [del("color", "red"), del("color", "green"), del("color", "blue")],
    ],
    [
      "two properties of one token",
      [
        retype("number", "space", "sm"),
        t => computeSetEdits(t, ["space", "sm"], "$value", 1),
      ],
    ],
    [
      "different edits far apart",
      [
        t => computeDeprecateEdits(t, ["color", "green"], "old"),
        retype("dimension", "space", "sm"),
        del("color", "red"),
      ],
    ],
    [
      "an edit inside what an earlier one put in",
      [
        t =>
          computeSetEdits(t, ["space", "sm"], "$value", {
            value: 1,
            unit: "px",
          }),
        t => computeSetEdits(t, ["space", "sm"], "$value", 2),
        del("space", "sm"),
      ],
    ],
    [
      "a step of two edits, in either order",
      [
        () => [
          { offset: 0, length: 1, content: "[" },
          { offset: 4, length: 0, content: "//" },
        ],
        t => [
          { offset: 6, length: 1, content: "'" },
          { offset: 0, length: 1, content: t[0] + "(" },
        ],
      ],
    ],
  ])("spells what the steps do one at a time: %s", (_, steps) => {
    expect(applyEdits(TEXT, combineEdits(TEXT, steps))).toBe(
      oneByOne(TEXT, steps),
    )
  })

  // Each token's edits read its neighbors, so the order they come in counts.
  const names = ["red", "green", "blue"]
  const orders = [
    [0, 1, 2],
    [0, 2, 1],
    [1, 0, 2],
    [1, 2, 0],
    [2, 0, 1],
    [2, 1, 0],
  ].map(order => order.map(i => names[i]))
  const kinds: Record<string, (name: string) => Step[]> = {
    delete: name => [del("color", name)],
    type: name => [retype("number", "color", name)],
    "type and value": name => [
      retype("number", "color", name),
      t => computeSetEdits(t, ["color", name], "$value", 1),
    ],
    deprecate: name => [t => computeDeprecateEdits(t, ["color", name], "old")],
    "value twice": name => [
      t => computeSetEdits(t, ["color", name], "$description", "a"),
      t => computeSetEdits(t, ["color", name], "$description", "b"),
    ],
  }
  it.each(Object.keys(kinds))("spells them whatever the order: %s", kind => {
    for (const order of orders) {
      const steps = order.flatMap(kinds[kind])
      expect(applyEdits(TEXT, combineEdits(TEXT, steps)), `${order}`).toBe(
        oneByOne(TEXT, steps),
      )
    }
  })

  it("reads the text a few times, not once for each token", () => {
    const tokens = Array.from({ length: 300 }, (_, i) => `t${i}`)
    const text = JSON.stringify(
      { a: Object.fromEntries(tokens.map(t => [t, { $value: 1 }])) },
      null,
      2,
    )
    const read = new Set<string>()
    const steps = tokens.map(
      (name): Step =>
        t => {
          read.add(t)
          return computeDeleteEdits(t, ["a", name])
        },
    )
    const edits = combineEdits(text, steps)
    expect(read.size).toBeLessThan(4)
    expect(applyEdits(text, edits)).toBe(oneByOne(text, steps))
  })

  it("comes back in order and apart, so it can be one ranged edit set", () => {
    const edits = combineEdits(TEXT, [
      retype("number", "space", "sm"),
      del("color", "red"),
    ])
    expect(edits).toHaveLength(2)
    expect(edits[0].offset + edits[0].length).toBeLessThan(edits[1].offset)
  })

  it("leaves what lies between two edits alone", () => {
    const steps = [retype("number", "space", "sm"), del("color", "red")]
    const edits = combineEdits(TEXT, steps)
    const alone = steps.flatMap(step => step(TEXT))
    expect(kept(TEXT, edits)).toBe(kept(TEXT, alone))
  })

  it("is nothing for no steps, and for steps that change nothing", () => {
    expect(combineEdits(TEXT, [])).toEqual([])
    expect(combineEdits(TEXT, [() => []])).toEqual([])
    expect(combineEdits("", [])).toEqual([])
  })
})
