/** Which themes a set of token files makes, and what each token is there. */
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import {
  fileSets,
  pathFrom,
  resolverSets,
  ThemeSetError,
  type ThemeFile,
  type ThemeSet,
} from "../../src/core"

const file = (uri: string, tokens: object): ThemeFile => ({
  uri,
  text: JSON.stringify(tokens),
})
const number = ($value: unknown) => ({ $type: "number", $value })
/** Theme to path to value, as resolved in that theme. */
const values = (sets: ThemeSet[]) =>
  Object.fromEntries(
    sets.map(s => [
      s.name,
      Object.fromEntries(
        [...s.tokens].map(([key, t]) => [
          key,
          t.reference ? s.lookup(t.reference)?.value : t.value,
        ]),
      ),
    ]),
  )
const refusal = (make: () => unknown) => {
  try {
    make()
  } catch (err) {
    expect(err).toBeInstanceOf(ThemeSetError)
    return (err as Error).message
  }
  throw new Error("not refused")
}

describe("themes from files", () => {
  it("makes one theme of files that share no token, in the files' order", () => {
    const sets = fileSets([
      file("a.json", { a: number("{b}") }),
      file("b.json", { b: number(2) }),
    ])
    expect(values(sets)).toEqual({ default: { a: 2, b: 2 } })
    expect([...sets[0].tokens.keys()]).toEqual(["a", "b"])
    expect(sets[0].lookup("nope")).toBeUndefined()
  })

  it("brings what one theme points at outside them into every theme, with what that leads to there", () => {
    const sets = fileSets(
      [
        file("light.json", { bg: number("{kit.white}"), base: number(1) }),
        file("dark.json", { bg: number("{kit.black}"), base: number("{far}") }),
      ],
      [
        file("kit.json", {
          kit: { white: number("{base}"), black: number(0), unused: number(9) },
          far: number("{deep}"),
          deep: number(5),
        }),
      ],
    )
    const reached = ["deep", "far", "kit.black", "kit.white"]
    for (const { tokens } of sets)
      expect([...tokens.keys()].sort()).toEqual(["base", "bg", ...reached])
    expect(sets.map(s => s.lookup("base")?.value)).toEqual([1, "{far}"])
  })

  it("makes a theme of each file that defines the same tokens, and shares the rest", () => {
    const sets = fileSets([
      file("dark.tokens.json", { theme: { bg: number("{base.black}") } }),
      file("light.tokens.json", { theme: { bg: number("{base.white}") } }),
      file("primitives.tokens.json", {
        base: { black: number(0), white: number(1) },
      }),
    ])
    expect(values(sets)).toEqual({
      dark: { "theme.bg": 0, "base.black": 0, "base.white": 1 },
      light: { "theme.bg": 1, "base.black": 0, "base.white": 1 },
    })
    expect(sets.map(s => s.filled)).toEqual([undefined, undefined])
  })

  it("keeps each brand's aliases on its own primitives", () => {
    const brand = (n: number) => ({ base: number(n), used: number("{base}") })
    expect(
      values(
        fileSets([
          file("brand-a.json", brand(1)),
          file("brand-b.json", brand(2)),
        ]),
      ),
    ).toEqual({
      "brand-a": { base: 1, used: 1 },
      "brand-b": { base: 2, used: 2 },
    })
  })

  it("joins the files of one folder into one theme, with a file only one has", () => {
    const sets = fileSets([
      file("tokens/dark/color.json", { bg: number(0) }),
      file("tokens/dark/space.json", { gap: number(4) }),
      file("tokens/light/color.json", { bg: number(1) }),
      file("tokens/light/only.json", { extra: number(9) }),
      file("tokens/light/space.json", { gap: number(8) }),
    ])
    expect(values(sets)).toEqual({
      dark: { bg: 0, gap: 4, extra: 9 },
      light: { bg: 1, gap: 8, extra: 9 },
    })
  })

  it("lays a theme that defines less over the one that defines everything", () => {
    const sets = fileSets([
      file("theme.dark.tokens", { bg: number("{black}") }),
      file("theme.tokens", { bg: number(1), black: number(0), gap: number(4) }),
    ])
    expect(values(sets)).toEqual({
      dark: { bg: 0, black: 0, gap: 4 },
      default: { bg: 1, black: 0, gap: 4 },
    })
    expect(sets.map(s => s.filled)).toEqual([
      { from: "default", count: 2 },
      undefined,
    ])
  })

  it("fills nothing when no theme defines all the others do", () => {
    const sets = fileSets([
      file("a.json", { x: number(1), only: number(1) }),
      file("b.json", { x: number(2), other: number(2) }),
    ])
    expect(values(sets)).toEqual({
      a: { x: 1, only: 1 },
      b: { x: 2, other: 2 },
    })
  })

  it("fills nothing when two themes could each be the one overridden", () => {
    const sets = fileSets([
      file("color/dark.json", { bg: number(0) }),
      file("color/dim.json", { bg: number(2) }),
      file("color/light.json", { bg: number(1) }),
      file("space/dark.json", { gap: number(4) }),
      file("space/light.json", { gap: number(8) }),
    ])
    expect(values(sets)).toEqual({
      dark: { bg: 0, gap: 4 },
      light: { bg: 1, gap: 8 },
      dim: { bg: 2 },
    })
  })

  it("names files by their whole paths when only the extension differs", () => {
    const sets = fileSets([
      file("theme.json", { x: number(1) }),
      file("theme.tokens.json", { x: number(2) }),
    ])
    expect(sets.map(s => s.name)).toEqual(["theme.json", "theme.tokens.json"])
  })

  it("refuses files that split in two unrelated ways", () => {
    expect(
      refusal(() =>
        fileSets([
          file("light.json", { bg: number(1) }),
          file("dark.json", { bg: number(0) }),
          file("cozy.json", { gap: number(8) }),
          file("compact.json", { gap: number(4) }),
        ]),
      ),
    ).toBe(
      "These files split into themes in more than one way: light, dark; cozy, compact. Name the files of one, or say how they combine in a resolver.",
    )
  })

  it("brings along what an alias reaches in another file, and nothing else", () => {
    const sets = fileSets(
      [file("app.json", { a: number("{b}"), gone: number("{nope}") })],
      [
        file("base.json", { b: number("{c}"), unused: number(3) }),
        file("node_modules/@acme/tokens/t.json", { c: number(7) }),
      ],
    )
    expect([...sets[0].tokens.keys()]).toEqual(["a", "gone", "b", "c"])
  })

  it("refuses a file with a JSON error, but reads one with an unknown $ key", () => {
    expect(refusal(() => fileSets([{ uri: "x.json", text: "{,}" }]))).toBe(
      "x.json is not valid JSON.",
    )
    expect(
      fileSets([file("x.json", { $odd: 1, a: number(1) })])[0].tokens.size,
    ).toBe(1)
  })
})

describe("themes from a resolver", () => {
  const resolver = (rest: object): ThemeFile =>
    file("tokens/app.resolver.json", { version: "2025.10", ...rest })
  const base = { name: "base", type: "set", sources: [{ a: number(1) }] }
  const modifier = (name: string, ...contexts: string[]) => ({
    name,
    type: "modifier",
    contexts: Object.fromEntries(
      contexts.map((c, i) => [c, [{ [name]: number(i) }]]),
    ),
  })
  const none = () => undefined

  it("makes one theme with no modifier, and one per combination otherwise", () => {
    expect(
      values(resolverSets(resolver({ resolutionOrder: [base] }), none)),
    ).toEqual({ default: { a: 1 } })
    expect(
      values(
        resolverSets(
          resolver({
            resolutionOrder: [
              base,
              modifier("theme", "light", "dark"),
              modifier("size", "small", "large"),
            ],
          }),
          none,
        ),
      ),
    ).toEqual({
      "light small": { a: 1, theme: 0, size: 0 },
      "light large": { a: 1, theme: 0, size: 1 },
      "dark small": { a: 1, theme: 1, size: 0 },
      "dark large": { a: 1, theme: 1, size: 1 },
    })
  })

  it("reads the example's files in the resolver's order", () => {
    const folder = "examples/09-resolver"
    const read = (path: string) => readFileSync(join(folder, path), "utf8")
    const sets = resolverSets(
      { uri: "tokens.resolver.json", text: read("tokens.resolver.json") },
      read,
    )
    expect(sets.map(s => s.name)).toEqual(["light", "dark", "darkHighContrast"])
    expect(sets.map(s => s.lookup("theme.background")?.reference)).toEqual([
      "color.white",
      "color.slate-900",
      "color.black",
    ])
  })

  it("refuses an error, a source it cannot read, and one with a JSON error", () => {
    expect(refusal(() => resolverSets(resolver({}), none))).toBe(
      'tokens/app.resolver.json: "resolutionOrder" is required and must be an array.',
    )
    const naming = resolver({
      resolutionOrder: [
        { name: "s", type: "set", sources: [{ $ref: "./gone.json" }] },
      ],
    })
    expect(refusal(() => resolverSets(naming, none))).toBe(
      "tokens/app.resolver.json names gone.json, which cannot be read.",
    )
    expect(refusal(() => resolverSets(naming, () => "{"))).toBe(
      "gone.json is not valid JSON.",
    )
  })

  it("refuses more combinations than anyone would import", () => {
    const contexts = ["a", "b", "c", "d", "e"]
    expect(
      refusal(() =>
        resolverSets(
          resolver({
            resolutionOrder: ["x", "y", "z"].map(n => modifier(n, ...contexts)),
          }),
          none,
        ),
      ),
    ).toBe("tokens/app.resolver.json makes 125 themes; this writes 64 at most.")
  })
})

it("finds a path from the file that writes it", () => {
  expect(pathFrom("a/b/r.json", "../c/x.json")).toBe("a/c/x.json")
  expect(pathFrom("r.json", "../../x.json")).toBe("../../x.json")
  expect(pathFrom("a/r.json", "./x.json")).toBe("a/x.json")
})
