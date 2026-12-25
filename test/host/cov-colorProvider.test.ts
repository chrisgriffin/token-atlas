/**
 * The raw-JSON color swatches and picker (`colorProvider.ts`): which `$value`s
 * get a swatch, and what the picker writes back over one, against the stand-in
 * `vscode` module.
 */
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("vscode", () => import("./vscode-stub"))

import * as stub from "./vscode-stub"
import { registerColorProvider } from "../../src/host/colorProvider"

type Provider = {
  provideDocumentColors(doc: unknown): stub.ColorInformation[]
  provideColorPresentations(
    color: stub.Color,
    context: { document: unknown; range: stub.Range },
  ): stub.ColorPresentation[]
}

/** A document whose `getText(range)` reads just that range, as VS Code's does. */
function doc(text: string, path = "/ws/colors.json", languageId = "json") {
  const at = (p: unknown) => (p as stub.Position).character
  return {
    uri: stub.Uri.file(path),
    languageId,
    getText: (range?: stub.Range) =>
      range ? text.slice(at(range.start), at(range.end)) : text,
    positionAt: (offset: number) => new stub.Position(0, offset),
    offsetAt: (position: stub.Position) => position.character,
  }
}

/** The range of the first `needle` in `text`. */
function rangeOf(text: string, needle: string): stub.Range {
  const start = text.indexOf(needle)
  return new stub.Range(
    new stub.Position(0, start),
    new stub.Position(0, start + needle.length),
  )
}

let provider: Provider

beforeEach(() => {
  stub.reset()
  const context = { subscriptions: [] as unknown[] }
  registerColorProvider(context as never)
  provider = stub.colorProviders[0] as Provider
  expect(context.subscriptions).toHaveLength(1)
})

describe("swatches", () => {
  it("gives a swatch over each concrete color $value, and none for aliases, other types or non-colors", () => {
    const text = JSON.stringify({
      color: {
        $type: "color",
        red: { $value: "#ff0000" },
        alias: { $value: "{color.red}" },
        bogus: { $value: "not a color" },
        nested: { blue: { $value: "#0000ff80" } },
      },
      size: { $type: "number", $value: 4 },
    })
    const found = provider.provideDocumentColors(doc(text))
    const swatches = found.map(c => ({
      text: text.slice(
        (c.range.start as stub.Position).character,
        (c.range.end as stub.Position).character,
      ),
      color: c.color,
    }))
    // Last in the file first: the walk pops a stack.
    expect(swatches).toEqual([
      {
        text: '"#0000ff80"',
        color: new stub.Color(0, 0, 1, expect.closeTo(0.5, 2) as never),
      },
      { text: '"#ff0000"', color: new stub.Color(1, 0, 0, 1) },
    ])
  })

  it("gives no swatch for a token a group only inherits, which has no $value in the file", () => {
    const text = JSON.stringify({
      light: { $type: "color", bg: { $value: "#ffffff" } },
      dark: { $extends: "{light}" },
    })
    const found = provider.provideDocumentColors(doc(text))
    expect(found).toHaveLength(1)
    expect(text.slice(rangeStart(found[0]), rangeEnd(found[0]))).toBe(
      '"#ffffff"',
    )
  })

  it("gives no swatch where a duplicate key hides the token's $value from the tree", () => {
    // JSON.parse keeps the last `c`; the tree lookup walks into the first.
    const text = '{"c": 1, "c": {"$type": "color", "$value": "#ff0000"}}'
    expect(provider.provideDocumentColors(doc(text))).toEqual([])
  })

  it("gives nothing for a document that is not a token file", () => {
    expect(
      provider.provideDocumentColors(doc('{ "plain": "#ff0000" }')),
    ).toEqual([])
  })

  it("gives nothing for an empty .tokens file", () => {
    expect(
      provider.provideDocumentColors(doc("", "/ws/new.tokens", "plaintext")),
    ).toEqual([])
  })
})

const rangeStart = (c: stub.ColorInformation) =>
  (c.range.start as stub.Position).character
const rangeEnd = (c: stub.ColorInformation) =>
  (c.range.end as stub.Position).character

describe("the picker", () => {
  const present = (text: string, needle: string, color: stub.Color) => {
    const range = rangeOf(text, needle)
    const out = provider.provideColorPresentations(color, {
      document: doc(text),
      range,
    })
    return { out, range }
  }

  it("writes nothing back to an installed package's file", () => {
    const text = JSON.stringify({ c: { $type: "color", $value: "#ff0000" } })
    const out = provider.provideColorPresentations(new stub.Color(0, 1, 0, 1), {
      document: doc(text, "/ws/node_modules/acme/colors.json"),
      range: rangeOf(text, '"#ff0000"'),
    })
    expect(out).toEqual([])
  })

  it("writes a hex string back over a hex string", () => {
    const text = JSON.stringify({ c: { $type: "color", $value: "#ff0000" } })
    const { out, range } = present(
      text,
      '"#ff0000"',
      new stub.Color(0, 1, 0, 1),
    )
    expect(out).toHaveLength(1)
    expect(out[0].label).toBe("#00ff00")
    expect(out[0].textEdit).toEqual(new stub.TextEdit(range, '"#00ff00"'))
  })

  it("writes a DTCG object back in the token's own color space", () => {
    const value = { colorSpace: "srgb", components: [1, 0, 0] }
    const text = JSON.stringify({ c: { $type: "color", $value: value } })
    const { out } = present(
      text,
      JSON.stringify(value),
      new stub.Color(0, 0, 1, 1),
    )
    expect(out[0].label).toBe("#0000ff")
    expect(JSON.parse(out[0].textEdit!.newText)).toEqual({
      colorSpace: "srgb",
      components: [0, 0, 1],
      hex: "#0000ff",
    })
  })

  it("keeps an explicit alpha of 1, and writes a translucent alpha", () => {
    const value = { colorSpace: "srgb", components: [1, 0, 0], alpha: 0.5 }
    const text = JSON.stringify({ c: { $type: "color", $value: value } })
    const opaque = present(
      text,
      JSON.stringify(value),
      new stub.Color(1, 0, 0, 1),
    )
    expect(JSON.parse(opaque.out[0].textEdit!.newText)).toMatchObject({
      alpha: 1,
    })
    const clear = present(
      text,
      JSON.stringify(value),
      new stub.Color(1, 0, 0, 0.25),
    )
    expect(JSON.parse(clear.out[0].textEdit!.newText)).toMatchObject({
      alpha: 0.25,
    })
  })

  it("writes sRGB when the value it replaces is neither a string nor a color object", () => {
    const text = JSON.stringify({ c: { $type: "color", $value: null } })
    const { out } = present(text, "null", new stub.Color(1, 1, 1, 1))
    expect(JSON.parse(out[0].textEdit!.newText)).toEqual({
      colorSpace: "srgb",
      components: [1, 1, 1],
      hex: "#ffffff",
    })
  })

  it("writes sRGB when the range's own text does not parse", () => {
    const value = { colorSpace: "display-p3", components: [1, 0, 0] }
    const text = JSON.stringify({ c: { $type: "color", $value: value } })
    // A range cut short of the closing brace: its text alone is not JSON.
    const { out } = present(
      text,
      JSON.stringify(value).slice(0, -1),
      new stub.Color(0, 0, 0, 1),
    )
    expect(out[0].label).toBe("#000000")
    expect(JSON.parse(out[0].textEdit!.newText)).toEqual({
      colorSpace: "srgb",
      components: [0, 0, 0],
      hex: "#000000",
    })
  })

  it("offers nothing over a document that does not parse", () => {
    const text = '{"c":{"$type":"color","$value":#ff0000}}'
    const { out } = present(text, "#ff0000", new stub.Color(0, 0, 0, 1))
    expect(out).toEqual([])
  })

  it("offers nothing for a color space it cannot convert to", () => {
    // `constructor` names no color space, but is a key of every object.
    const value = { colorSpace: "constructor", components: [1, 0, 0] }
    const text = JSON.stringify({ c: { $type: "color", $value: value } })
    const { out } = present(
      text,
      JSON.stringify(value),
      new stub.Color(0, 0, 1, 1),
    )
    expect(out).toEqual([])
  })

  it("offers nothing when the range is not a $value", () => {
    const extension = { colorSpace: "srgb" }
    const text = JSON.stringify({
      c: { $type: "color", $value: "#ff0000", $extensions: extension },
    })
    const { out } = present(
      text,
      JSON.stringify(extension),
      new stub.Color(0, 0, 1, 1),
    )
    expect(out).toEqual([])
  })

  it("offers nothing when the document has no JSON at all", () => {
    const out = provider.provideColorPresentations(new stub.Color(0, 0, 1, 1), {
      document: doc(""),
      range: new stub.Range(new stub.Position(0, 0), new stub.Position(0, 0)),
    })
    expect(out).toEqual([])
  })
})
