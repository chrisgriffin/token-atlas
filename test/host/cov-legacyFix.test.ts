/**
 * The lightbulb on a pre-2025.10 `$value` (`src/host/legacyFix.ts`): one
 * "Convert" action per legacy value under the cursor, plus "Convert all" when
 * the file has more than one, each a ranged edit.
 */
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("vscode", () => import("./vscode-stub"))

import * as stub from "./vscode-stub"
import { registerLegacyFix } from "../../src/host/legacyFix"

type Provider = {
  provideCodeActions(
    doc: unknown,
    range: stub.Range,
    context: { diagnostics: stub.Diagnostic[] },
  ): stub.CodeAction[]
}

let provider: Provider
let registeredWith: unknown[]

beforeEach(() => {
  stub.reset()
  const spy = vi.spyOn(stub.languages, "registerCodeActionsProvider")
  const subscriptions: unknown[] = []
  registerLegacyFix({ subscriptions } as never)
  registeredWith = spy.mock.calls[0] as unknown[]
  provider = registeredWith[1] as Provider
  expect(subscriptions).toHaveLength(1)
  spy.mockRestore()
})

const at = (offset: number) =>
  new stub.Range(new stub.Position(0, offset), new stub.Position(0, offset))

const TWO =
  '{"a":{"$type":"color","$value":"#ff0000"},"b":{"$type":"dimension","$value":"16px"}}'

describe("legacy $value quick fix", () => {
  it("registers quick fixes for token documents", () => {
    expect(registeredWith[2]).toEqual({ providedCodeActionKinds: ["quickfix"] })
  })

  it("offers nothing outside a token document", () => {
    const { doc } = stub.openDocument("/ws/package.json", '{"name":"x"}')
    expect(
      provider.provideCodeActions(doc, at(2), { diagnostics: [] }),
    ).toEqual([])
  })

  it("offers nothing in an installed package's file", () => {
    const { doc } = stub.openDocument(
      "/ws/node_modules/acme/a.tokens.json",
      TWO,
    )
    const inA = TWO.indexOf("#ff0000")
    expect(
      provider.provideCodeActions(doc, at(inA), { diagnostics: [] }),
    ).toEqual([])
  })

  it("converts the value under the cursor, and every one in the file", async () => {
    const { doc } = stub.openDocument("/ws/a.tokens.json", TWO)
    const inA = TWO.indexOf("#ff0000")
    const ours = new stub.Diagnostic(at(inA), "legacy", 1)
    ours.source = "Token Atlas"
    const theirs = new stub.Diagnostic(at(inA), "other", 1)
    theirs.source = "json"
    const elsewhere = new stub.Diagnostic(at(TWO.indexOf("16px")), "legacy", 1)
    elsewhere.source = "Token Atlas"

    const actions = provider.provideCodeActions(doc, at(inA), {
      diagnostics: [ours, theirs, elsewhere],
    })
    expect(actions.map(a => a.title)).toEqual([
      "Convert to DTCG 2025.10",
      "Convert all 2 legacy values in this file to DTCG 2025.10",
    ])
    expect(actions.every(a => a.kind === "quickfix")).toBe(true)
    // Only the diagnostic it fixes: ours, on this token.
    expect(actions[0].diagnostics).toEqual([ours])

    const one = actions[0].edit!.replacements
    expect(one).toHaveLength(1)
    expect(one[0].range.start).toEqual(new stub.Position(0, inA - 1))
    expect(one[0].content).toContain('"colorSpace": "srgb"')

    expect(await stub.workspace.applyEdit(actions[1].edit!)).toBe(true)
    const converted = JSON.parse(doc.getText())
    expect(converted.a.$value.colorSpace).toBe("srgb")
    expect(converted.b.$value).toEqual({ value: 16, unit: "px" })
  })

  it("offers no 'Convert all' when the file has one legacy value", () => {
    const text = '{"a":{"$type":"color","$value":"#ff0000"}}'
    const { doc } = stub.openDocument("/ws/one.tokens.json", text)
    const actions = provider.provideCodeActions(doc, at(text.indexOf("#ff")), {
      diagnostics: [],
    })
    expect(actions.map(a => a.title)).toEqual(["Convert to DTCG 2025.10"])
  })

  it("offers nothing where the cursor is on no legacy value", () => {
    const text = '{"a":{"$type":"color","$value":"#ff0000"}}  '
    const { doc } = stub.openDocument("/ws/one.tokens.json", text)
    expect(
      provider.provideCodeActions(doc, at(text.length), { diagnostics: [] }),
    ).toEqual([])
  })
})
