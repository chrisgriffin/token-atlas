/**
 * The two lint rules that compare colors, contrast and ramp order, in every
 * theme (#170): the modes a token writes under `$extensions.mode`, and the
 * contexts a resolver gives. One finding however many themes fail.
 */
import { describe, expect, it } from "vitest"
import { lintDoc } from "./lint-run"
import {
  indexTokens,
  parseTokens,
  resolveAliases,
  type ThemeSet,
  type TokenNode,
} from "../../src/core"

/** A token whose value is `value`, and `modes[name]` in each mode. */
const token = (value: unknown, modes?: Record<string, unknown>) => ({
  $type: "color",
  $value: value,
  ...(modes && { $extensions: { mode: modes } }),
})
const gray = (v: number) => ({ colorSpace: "srgb", components: [v, v, v] })
// Contrast on white: black 21:1, 0.6 gray 2.84:1, 0.7 gray 2.1:1.
const [BLACK, MID, PALE, WHITE] = [0, 0.6, 0.7, 1].map(gray)

const lint = (
  doc: object,
  config: object,
  contexts: ThemeSet[] = [],
  external?: Map<string, TokenNode>,
  localScope?: (key: string) => boolean,
) =>
  lintDoc(doc, config, external, localScope, contexts).map(
    i => `${i.path.join(".")}: ${i.message}`,
  )

const PAIR = { contrastPairs: [{ foreground: "text", background: "page" }] }

/** A modifier's contexts, each the tokens of one document. */
const contexts = (title: string, docs: Record<string, object>): ThemeSet => ({
  title,
  themes: Object.entries(docs).map(([name, doc]) => {
    const tokens = resolveAliases(parseTokens(JSON.stringify(doc)))
    return { name, at: t => tokens.get(t.path.join(".")) }
  }),
})

describe("contrast in every theme (#170)", () => {
  it("flags a pair that fails only in the dark mode, naming it", () => {
    expect(
      lint(
        {
          text: token(BLACK, { light: BLACK, dark: MID }),
          page: token(WHITE, { light: WHITE, dark: PALE }),
        },
        PAIR,
      ),
    ).toEqual([
      'text: "text" on "page" has contrast 1.35:1 in dark, below WCAG AA (4.5:1).',
    ])
  })

  it("is silent when every mode passes, though a mix of two would fail", () => {
    expect(
      lint(
        {
          text: token(BLACK, { light: BLACK, dark: WHITE }),
          page: token(WHITE, { light: WHITE, dark: BLACK }),
        },
        PAIR,
      ),
    ).toEqual([])
  })

  it("reads a mode only one side writes, or that a reference reaches, against the other's $value", () => {
    expect(
      lint({ text: token(BLACK), page: token(WHITE, { dim: BLACK }) }, PAIR),
    ).toEqual([
      'text: "text" on "page" has contrast 1:1 in dim, below WCAG AA (4.5:1).',
    ])
    const external = indexTokens(
      parseTokens(JSON.stringify({ base: token(BLACK, { dark: PALE }) })),
    )
    expect(
      lint({ text: token("{base}"), page: token(WHITE) }, PAIR, [], external),
    ).toEqual([
      'text: "text" on "page" has contrast 2.1:1 in dark, below WCAG AA (4.5:1).',
    ])
  })

  it("lists several failing themes in one finding, those with one ratio together", () => {
    expect(
      lint(
        {
          text: token(MID, { light: MID, dark: BLACK, dim: PALE }),
          page: token(WHITE),
        },
        PAIR,
      ),
    ).toEqual([
      'text: "text" on "page" has contrast 2.84:1 in $value and light, 2.1:1 in dim, below WCAG AA (4.5:1).',
    ])
  })

  it("says every theme once when they all fail, with the range where they differ", () => {
    const page = token(WHITE, { light: WHITE, dark: WHITE })
    expect(
      lint({ text: token(MID, { light: MID, dark: PALE }), page }, PAIR),
    ).toEqual([
      'text: "text" on "page" has contrast 2.1:1 to 2.84:1 in every theme, below WCAG AA (4.5:1).',
    ])
    expect(
      lint(
        {
          text: token(BLACK, { dark: WHITE }),
          page: token(BLACK, { dark: WHITE }),
        },
        PAIR,
      ),
    ).toEqual([
      'text: "text" on "page" has contrast 1:1 in every theme, below WCAG AA (4.5:1).',
    ])
  })

  it("names no theme for a pair that is the same in all of them", () => {
    const modes = { light: MID, dark: MID }
    expect(lint({ text: token(MID, modes), page: token(WHITE) }, PAIR)).toEqual(
      ['text: "text" on "page" has contrast 2.84:1, below WCAG AA (4.5:1).'],
    )
  })

  it("says which theme a side is not a color in, and still judges the others", () => {
    expect(
      lint(
        {
          text: token(BLACK, { dark: MID, print: "{gone}" }),
          page: token(WHITE),
        },
        PAIR,
      ),
    ).toEqual([
      'text: Contrast of "text" on "page" could not be checked in print: "text" does not resolve to a color.',
      'text: "text" on "page" has contrast 2.84:1 in dark, below WCAG AA (4.5:1).',
    ])
    expect(
      lint({ text: token(BLACK), page: token(WHITE, { dark: 1 }) }, PAIR),
    ).toEqual([
      'text: Contrast of "text" on "page" could not be checked in dark: "page" does not resolve to a color.',
    ])
  })

  it("checks a resolver's contexts, in place of the one reading the workspace gives", () => {
    const light = { text: token(BLACK), page: token(WHITE) }
    const dark = { text: token(MID), page: token(PALE) }
    // The document alone would fail; each context decides for itself.
    expect(
      lint({ text: token(PALE), page: token(WHITE) }, PAIR, [
        contexts("theme", { light, dark }),
      ]),
    ).toEqual([
      'text: "text" on "page" has contrast 1.35:1 in dark, below WCAG AA (4.5:1).',
    ])
  })

  it("says which modifier a context is of when several change the pair", () => {
    const fine = { text: token(BLACK), page: token(WHITE) }
    const faint = { text: token(MID), page: token(WHITE) }
    expect(
      lint(fine, PAIR, [
        contexts("theme", { light: fine, dark: faint }),
        contexts("contrast", { normal: fine, low: faint }),
        contexts("density", { cozy: fine, compact: fine }),
      ]),
    ).toEqual([
      'text: "text" on "page" has contrast 2.84:1 in dark (theme) and low (contrast), below WCAG AA (4.5:1).',
    ])
  })

  it("judges a resolver whose contexts agree, when they read the pair unlike the rest", () => {
    const fine = { text: token(BLACK), page: token(WHITE) }
    const faint = { text: token(MID), page: token(WHITE) }
    const themed = contexts("theme, a", {
      light: fine,
      dark: { text: token(WHITE), page: token(BLACK) },
    })
    const sized = contexts("size, b", { small: faint, large: faint })
    const found =
      'text: "text" on "page" has contrast 2.84:1 in small (size, b) and large (size, b), below WCAG AA (4.5:1).'
    expect(lint(fine, PAIR, [themed, sized])).toEqual([found])
    expect(
      lint(fine, PAIR, [contexts("size, a", { small: fine }), sized]),
    ).toEqual([found])
    expect(lint(fine, PAIR, [contexts("size, c", { small: {} })])).toEqual([])
    expect(lint(fine, PAIR, [contexts("size, d", { small: fine })])).toEqual([])
  })

  it("judges a lone resolver whose contexts agree, when they read the pair unlike lookup", () => {
    const fine = { text: token(BLACK), page: token(WHITE) }
    const faint = { text: token(MID), page: token(WHITE) }
    const sized = contexts("size", { small: faint, large: faint })
    expect(lint(fine, PAIR, [sized])).toEqual([
      'text: "text" on "page" has contrast 2.84:1 in every theme, below WCAG AA (4.5:1).',
    ])
  })

  it("says the one theme that has both sides, not every theme", () => {
    const page = token(WHITE)
    expect(
      lint({ text: token(MID), page }, PAIR, [
        contexts("theme", {
          light: { text: token(MID), page },
          dark: { page },
        }),
      ]),
    ).toEqual([
      'text: "text" on "page" has contrast 2.84:1 in light, below WCAG AA (4.5:1).',
    ])
  })

  it("skips a context without one of the sides, and judges a pair no context has whole as the file has it", () => {
    const doc = { text: token(MID), page: token(WHITE) }
    const only = (name: "text" | "page", value: unknown) => ({
      [name]: token(value),
    })
    expect(
      lint(doc, PAIR, [
        contexts("theme", {
          light: { text: token(BLACK), page: token(WHITE) },
          dark: { text: token(PALE), page: token(WHITE) },
          print: only("text", WHITE),
        }),
      ]),
    ).toEqual([
      'text: "text" on "page" has contrast 2.1:1 in dark, below WCAG AA (4.5:1).',
    ])
    expect(
      lint(doc, PAIR, [
        contexts("theme", {
          a: only("text", BLACK),
          b: only("text", PALE),
          c: only("page", WHITE),
        }),
      ]),
    ).toEqual([
      'text: "text" on "page" has contrast 2.84:1, below WCAG AA (4.5:1).',
    ])
  })

  it("checks nothing in a Tokens Studio set the active theme turns off, whatever its modes", () => {
    const set = {
      text: token(BLACK, { dark: WHITE }),
      page: token(WHITE),
    }
    const pairs = (name: string) => ({
      contrastPairs: [
        { foreground: `${name}.text`, background: `${name}.page` },
      ],
    })
    const onlyOn = (key: string) => key.startsWith("on.")
    const doc = { on: set, off: set }
    expect(lint(doc, pairs("off"), [], undefined, onlyOn)).toEqual([])
    expect(lint(doc, pairs("on"), [], undefined, onlyOn)).toEqual([
      'on.text: "on.text" on "on.page" has contrast 1:1 in dark, below WCAG AA (4.5:1).',
    ])
  })
})

describe("ramp order in every theme (#170)", () => {
  const RAMP = { rampPaths: ["gray"] }
  /** A ramp: each step's `$value`, and its dark one. */
  const ramp = (...steps: [number, number?][]) => ({
    gray: Object.fromEntries(
      steps.map(([value, dark], i) => [
        `${(i + 1) * 100}`,
        token(
          gray(value),
          dark === undefined ? undefined : { dark: gray(dark) },
        ),
      ]),
    ),
  })

  it("flags a step that reverses the ramp only in the dark mode, naming it", () => {
    expect(
      lint(ramp([0.1, 0.9], [0.3, 0.2], [0.5, 0.5], [0.7, 0.1]), RAMP),
    ).toEqual([
      'gray.300: "gray.300" is lighter than the step before it, "gray.200", reversing the ramp in dark.',
    ])
  })

  it("lets a dark ramp run the other way", () => {
    expect(lint(ramp([0.1, 0.9], [0.5, 0.5], [0.9, 0.1]), RAMP)).toEqual([])
  })

  it("reports a step wrong in every theme once, and names none where no theme changes the ramp", () => {
    expect(
      lint(ramp([0.1, 0.2], [0.5, 0.6], [0.3, 0.4], [0.9, 1]), RAMP),
    ).toEqual([
      'gray.300: "gray.300" is darker than the step before it, "gray.200", reversing the ramp in every theme.',
    ])
    expect(lint(ramp([0.1], [0.5], [0.3], [0.9]), RAMP)).toEqual([
      'gray.300: "gray.300" is darker than the step before it, "gray.200", reversing the ramp.',
    ])
  })

  it("checks a resolver's contexts, leaving out a step one does not have", () => {
    const { gray: steps } = ramp([0.1], [0.5], [0.3], [0.9])
    const { "300": _, ...without } = steps
    expect(
      lint(ramp([0.1], [0.5], [0.6], [0.9]), RAMP, [
        contexts("theme", {
          light: ramp([0.1], [0.5], [0.6], [0.9]),
          dark: { gray: steps },
          dim: { gray: without },
        }),
      ]),
    ).toEqual([
      'gray.300: "gray.300" is darker than the step before it, "gray.200", reversing the ramp in dark.',
    ])
  })
})
