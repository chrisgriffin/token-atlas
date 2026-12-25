/**
 * Per-mode values written inside a token, `$extensions.mode` (#148): what the
 * core reads there, over the 09-inline-modes set, whose files are split the
 * way the agentic-ds system splits them (primitives and semantics, a dark
 * value on each semantic color).
 */
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { applyEdits, type Edit } from "jsonc-parser"
import {
  aliasCompletionContext,
  computeAliasRenameEdits,
  computeReferenceRenameEdits,
  computeRenameEdits,
  computeRetargetEdits,
  indexTokens,
  lintTokens,
  modeLookup,
  parseLintConfig,
  parseTokens,
  referencesOf,
  resolveAliases,
  resolveValue,
  tokenReferenceAtOffset,
  tokenReferences,
  tokenValues,
  validate,
  type TokenNode,
} from "../../src/core"

const SET = join(__dirname, "../fixtures/architectures/09-inline-modes")
const read = (file: string) => readFileSync(join(SET, file), "utf8")
const PRIMITIVES = read("primitives/color.json")
const SEMANTICS = read("semantics/color.json")

const primitives = () => indexTokens(parseTokens(PRIMITIVES))
const json = (v: unknown) => JSON.stringify(v, null, 2)
/** The issues `text` has against the primitives, as `path: message`. */
const issues = (text: string, external = primitives()) => {
  const model = parseTokens(text)
  resolveAliases(model, external)
  return validate(model, external).issues.map(
    i => `${i.path.join(".")}: ${i.message}`,
  )
}
/** `text` with every edit in `edits` applied, as changed lines. */
const changed = (text: string, edits: Edit[]) => {
  const before = text.split("\n")
  return applyEdits(text, edits)
    .split("\n")
    .filter((line, i) => line !== before[i])
    .map(line => line.trim())
}
const token = (value: object) =>
  indexTokens(parseTokens(json({ t: value }))).get("t")!

describe("per-mode values (#148)", () => {
  it("lists $value first, then each mode's, bare or as { $value }", () => {
    const fg = indexTokens(parseTokens(SEMANTICS)).get("color.fg.default")!
    expect(tokenValues(fg)).toEqual([
      { value: "{color.neutral.900}", path: ["$value"] },
      {
        mode: "light",
        value: "{color.neutral.900}",
        path: ["$extensions", "mode", "light"],
      },
      {
        mode: "dark",
        value: "{color.neutral.50}",
        path: ["$extensions", "mode", "dark", "$value"],
      },
    ])
  })

  it("reads no modes from an extension that is not an object of them", () => {
    for (const $extensions of [{}, { mode: "dark" }, { mode: ["{a}"] }])
      expect(tokenValues(token({ $value: 1, $extensions }))).toHaveLength(1)
  })

  it("collects the references of every value, composites included", () => {
    const t = token({
      $type: "shadow",
      $value: { color: "{a}" },
      $extensions: { mode: { dark: { color: "{b}", blur: "{c}" } } },
    })
    expect(referencesOf(t)).toEqual(["a", "b", "c"])
  })

  it("resolves in a mode through the whole chain, else by $value", () => {
    const all = new Map<string, TokenNode>([
      ...primitives(),
      ...indexTokens(parseTokens(SEMANTICS)),
    ])
    const inMode = (key: string, mode?: string) =>
      resolveValue(
        `{${key}}`,
        modeLookup(k => all.get(k), mode),
      )
    // `page` has no dark value of its own, but what it aliases does.
    expect(inMode("color.bg.page", "dark")).toMatchObject({ hex: "#0a0a0a" })
    expect(inMode("color.bg.page", "light")).toMatchObject({ hex: "#ffffff" })
    expect(inMode("color.bg.page")).toMatchObject({ hex: "#ffffff" })
    expect(inMode("color.bg.page", "print")).toMatchObject({ hex: "#ffffff" })
    expect(inMode("gone", "dark")).toBe("{gone}")
  })
})

describe("per-mode reference: rename (#148)", () => {
  it("rewrites a dark alias in another file, and nothing else", () => {
    const edits = computeReferenceRenameEdits(
      SEMANTICS,
      "color.neutral.950",
      "color.neutral.1000",
    )
    expect(changed(SEMANTICS, edits)).toEqual([
      '"dark": "{color.neutral.1000}"',
    ])
  })

  it("rewrites every value of a token when a group moves", () => {
    const edits = computeReferenceRenameEdits(
      SEMANTICS,
      "color.neutral",
      "color.gray",
    )
    expect(changed(SEMANTICS, edits)).toEqual([
      '"dark": "{color.gray.950}"',
      '"$value": "{color.gray.900}",',
      '"light": "{color.gray.900}",',
      '"dark": { "$value": "{color.gray.50}" }',
    ])
  })

  const LOCAL = json({
    ink: { $value: 1 },
    text: {
      $value: 2,
      $extensions: { mode: { dark: "{ink}" }, other: { note: "{ink}" } },
    },
  })

  it("rewrites one in the same file, and leaves other extensions alone", () => {
    expect(changed(LOCAL, computeRenameEdits(LOCAL, ["ink"], "black"))).toEqual(
      ['"black": {', '"dark": "{black}"'],
    )
  })

  it("moves it to the new name when the old one stays as an alias", () => {
    const next = applyEdits(
      LOCAL,
      computeAliasRenameEdits(LOCAL, ["ink"], "black"),
    )
    const after = indexTokens(parseTokens(next))
    expect(after.get("ink")!.reference).toBe("black")
    expect(referencesOf(after.get("text")!)).toEqual(["black"])
  })
})

describe("per-mode reference: in the editor (#148)", () => {
  const at = (needle: string) => SEMANTICS.indexOf(needle) + 4

  it("names the token under the cursor", () => {
    expect(tokenReferenceAtOffset(SEMANTICS, at("{color.neutral.950}"))).toBe(
      "color.neutral.950",
    )
    expect(tokenReferenceAtOffset(SEMANTICS, at("{color.neutral.50}"))).toBe(
      "color.neutral.50",
    )
    const note = json({ t: { $value: 1, $extensions: { note: "{a.b}" } } })
    expect(
      tokenReferenceAtOffset(note, note.indexOf("{a.b}") + 2),
    ).toBeUndefined()
  })

  it("says which mode's value a completion is in", () => {
    const span = { inString: true, start: 5, end: 5 }
    const context = (needle: string) => {
      const found = aliasCompletionContext(SEMANTICS, at(needle))
      return { ...found, ...span }
    }
    expect(context("{color.neutral.950}")).toEqual({
      tokenPath: ["color", "bg", "canvas"],
      mode: "dark",
      subPath: [],
      ...span,
    })
    expect(context("{color.neutral.50}")).toMatchObject({ mode: "dark" })
    expect(context("{color.white}").mode).toBeUndefined()
  })
})

describe("per-mode reference: problems (#148)", () => {
  it("finds none in the set as written", () => {
    expect(issues(SEMANTICS)).toEqual([])
  })

  it("reports a missing target on the mode's own key", () => {
    const text = SEMANTICS.replace("neutral.950", "neutral.1000").replace(
      "neutral.50}",
      "neutral.5}",
    )
    expect(issues(text)).toEqual([
      'color.bg.canvas.$extensions.mode.dark: Mode "dark": Unresolved reference: {color.neutral.1000}',
      'color.fg.default.$extensions.mode.dark.$value: Mode "dark": Unresolved reference: {color.neutral.5}',
    ])
  })

  it("reports a chain that ends nowhere in that mode only", () => {
    const text = json({
      a: { $type: "number", $value: 1, $extensions: { mode: { dark: "{b}" } } },
      b: {
        $type: "number",
        $value: 1,
        $extensions: { mode: { dark: "{gone}", light: "{a}" } },
      },
    })
    expect(issues(text)).toEqual([
      'a.$extensions.mode.dark: Mode "dark": Unresolved reference: {b} leads to {gone}, which does not exist.',
      'b.$extensions.mode.dark: Mode "dark": Unresolved reference: {gone}',
    ])
  })

  it("reports a cycle within one mode, whole or inside a composite", () => {
    const text = json({
      a: { $type: "number", $value: "{b}" },
      b: { $type: "number", $value: 1, $extensions: { mode: { dark: "{a}" } } },
      s: {
        $type: "strokeStyle",
        $value: "solid",
        $extensions: { mode: { dark: { dashArray: ["{s}"] } } },
      },
    })
    expect(issues(text)).toEqual([
      'b.$extensions.mode.dark: Mode "dark": Reference cycle detected starting at {a}',
      's.$extensions.mode.dark: Mode "dark": Reference cycle detected through {s}',
    ])
  })

  it("leaves a composite's dangling sub-reference to that composite, in every alias form", () => {
    const base = {
      $type: "shadow",
      $value: {
        color: "{missing}",
        offsetX: { value: 0, unit: "px" },
        offsetY: { value: 1, unit: "px" },
        blur: { value: 2, unit: "px" },
        spread: { value: 0, unit: "px" },
      },
    }
    const text = json({
      shadow: { base },
      chain: { $type: "shadow", $value: "{shadow.base}" },
      x: {
        $type: "shadow",
        $value: "{shadow.base}",
        $extensions: { mode: { dark: "{shadow.base}" } },
      },
      y: {
        $type: "shadow",
        $value: "{shadow.base}",
        $extensions: { mode: { dark: { $value: "{shadow.base}" } } },
      },
      z: {
        $type: "shadow",
        $value: "{shadow.base}",
        $extensions: { mode: { dark: "{chain}" } },
      },
    })
    expect(issues(text)).toEqual([
      "shadow.base: Unresolved reference: {missing}",
    ])
  })

  it("reports a $ref pointer that names no value", () => {
    const text = json({
      a: { $type: "number", $value: 1 },
      b: {
        $type: "number",
        $value: 1,
        $extensions: { mode: { dark: { $ref: "#/a/$value/x" } } },
      },
    })
    expect(issues(text)).toEqual([
      'b.$extensions.mode.dark: Mode "dark": Unresolved reference: #/a/$value/x (no value at that path, or a reference cycle).',
    ])
  })

  it("does not call two modes that point at each other a cycle", () => {
    const text = json({
      a: {
        $type: "number",
        $value: 1,
        $extensions: { mode: { light: "{b}" } },
      },
      b: { $type: "number", $value: 1, $extensions: { mode: { dark: "{a}" } } },
    })
    expect(issues(text)).toEqual([])
  })

  it("leaves a composite that only fails further on to the token that fails", () => {
    const text = json({
      s: {
        $type: "strokeStyle",
        $value: "solid",
        $extensions: { mode: { dark: { dashArray: ["{d}"] } } },
      },
      d: { $type: "dimension", $value: "{gone}" },
    })
    expect(issues(text)).toEqual(["d: Unresolved reference: {gone}"])
  })
})

describe("per-mode reference: uses (#148)", () => {
  it("is listed at its own string, which a retarget rewrites", () => {
    const model = parseTokens(SEMANTICS)
    const uses = tokenReferences(model, primitives()).filter(
      r => r.reference === "color.neutral.950",
    )
    expect(uses.map(u => [u.path.join("."), u.target?.path.join(".")])).toEqual(
      [["color.bg.canvas.$extensions.mode.dark", "color.neutral.950"]],
    )
    expect(
      changed(
        SEMANTICS,
        computeRetargetEdits(
          SEMANTICS,
          uses[0].path,
          "color.neutral.950",
          "color.neutral.900",
        ),
      ),
    ).toEqual(['"dark": "{color.neutral.900}"'])
  })

  it("counts for the tier rule, once per target", () => {
    const { config } = parseLintConfig(
      json({ tiers: ["primitive", "semantic"] }),
    )
    const model = parseTokens(
      json({
        primitive: {
          a: {
            $value: 1,
            $extensions: {
              mode: { light: "{semantic.b}", dark: "{semantic.b}" },
            },
          },
        },
        semantic: { b: { $value: 1 } },
      }),
    )
    expect(lintTokens(model, config).map(i => i.message)).toEqual([
      expect.stringContaining('aliases "semantic.b" in the higher tier'),
    ])
  })
})
