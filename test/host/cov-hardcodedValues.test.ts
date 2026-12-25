/**
 * `tokenAtlas.hardcodedValues` against the stand-in `vscode` module: which
 * literals in a stylesheet are reported, at what severity, when they are
 * checked again, and the quick fix that replaces one with its token.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("vscode", () => import("./vscode-stub"))

import * as stub from "./vscode-stub"
import { registerHardcodedValues } from "../../src/host/hardcodedValues"
import {
  buildWorkspaceIndex,
  invalidateWorkspaceIndex,
  registerIndexInvalidation,
  setActiveSet,
} from "../../src/host/workspaceIndex"

type Disposable = { dispose(): void }
type Provider = {
  provideCodeActions(
    document: unknown,
    range: unknown,
    context: { diagnostics: stub.Diagnostic[] },
  ): stub.CodeAction[]
}

async function waitFor(check: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 200; i++) {
    if (check()) return
    await new Promise(r => setTimeout(r, 10))
  }
  throw new Error(`timed out waiting for ${what}`)
}
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
async function settle(): Promise<void> {
  await buildWorkspaceIndex()
  await sleep(30)
}

const TOKENS = JSON.stringify({
  space: { $type: "dimension", $value: { value: 20, unit: "px" } },
  red: { $type: "color", $value: "#ff0000" },
  brand: { $type: "color", $value: "#ff0000" },
})

const published = (path: string) =>
  stub.collections
    .get("token-atlas-hardcoded")
    ?.get(stub.Uri.file(path).toString())
const start = (d: stub.Diagnostic) => (d.range.start as stub.Position).character

let context: { subscriptions: Disposable[] }
let provider: Provider

beforeEach(() => {
  stub.reset()
  stub.disk.set("/ws/tokens.json", TOKENS)
  context = { subscriptions: [] }
  registerIndexInvalidation(context as never)
  setActiveSet([])
  invalidateWorkspaceIndex()
  const spy = vi.spyOn(stub.languages, "registerCodeActionsProvider")
  registerHardcodedValues(context as never)
  provider = (spy.mock.calls[0] as unknown[])[1] as Provider
  spy.mockRestore()
})

afterEach(() => {
  for (const d of context.subscriptions) d.dispose()
})

const CSS = ".a { margin: 20px; color: #ff0000; padding: 3px; }\n"

describe("hardcoded values", () => {
  it("reports each literal equal to a token, naming one token or counting several, and offers a fix per token", async () => {
    stub.settings.global.hardcodedValues = "warning"
    const { doc } = stub.openDocument("/ws/site.css", CSS, "css")
    await waitFor(() => published("/ws/site.css") !== undefined, "the check")
    const diags = published("/ws/site.css")!
    expect(diags.map(d => [d.message, d.severity, start(d)])).toEqual([
      [
        "20px matches token space",
        stub.DiagnosticSeverity.Warning,
        CSS.indexOf("20px"),
      ],
      [
        "#ff0000 matches 2 tokens: brand, red",
        stub.DiagnosticSeverity.Warning,
        CSS.indexOf("#ff0000"),
      ],
    ])
    expect(diags[0].source).toBe("Token Atlas")
    expect(diags[0].code).toBe("hardcoded-value")

    const other = new stub.Diagnostic(diags[0].range, "other", 1)
    other.code = "something-else"
    // A hardcoded-value diagnostic at a range nothing was reported at.
    const stale = new stub.Diagnostic(
      new stub.Range(new stub.Position(0, 1), new stub.Position(0, 2)),
      "stale",
      1,
    )
    stale.code = "hardcoded-value"
    const actions = provider.provideCodeActions(doc, diags[1].range, {
      diagnostics: [other, stale, ...diags],
    })
    expect(actions.map(a => [a.title, a.kind, a.isPreferred])).toEqual([
      ["Replace with var(--space)", "quickfix", undefined],
      ["Replace with var(--brand)", "quickfix", undefined],
      ["Replace with var(--red)", "quickfix", undefined],
    ])
    expect(actions[0].diagnostics).toEqual([diags[0]])
    expect(actions[0].edit!.get(doc.uri)).toEqual([
      { range: diags[0].range, newText: "var(--space)" },
    ])
  })

  it("offers no fix in an installed package's stylesheet", async () => {
    stub.settings.global.hardcodedValues = "warning"
    const path = "/ws/node_modules/acme/site.css"
    const { doc } = stub.openDocument(path, CSS, "css")
    await waitFor(() => published(path) !== undefined, "the check")
    const diags = published(path)!
    expect(diags).toHaveLength(2)
    expect(
      provider.provideCodeActions(doc, diags[1].range, { diagnostics: diags }),
    ).toEqual([])
  })

  it("is a hint when asked, and offers no fix for a document it never checked", async () => {
    stub.settings.global.hardcodedValues = "hint"
    stub.openDocument("/ws/site.scss", ".a { margin: 20px; }\n", "scss")
    await waitFor(() => published("/ws/site.scss") !== undefined, "the check")
    expect(published("/ws/site.scss")!.map(d => d.severity)).toEqual([
      stub.DiagnosticSeverity.Hint,
    ])

    const unchecked = stub.Uri.file("/ws/never.css")
    const d = new stub.Diagnostic(published("/ws/site.scss")![0].range, "x", 1)
    d.code = "hardcoded-value"
    expect(
      provider.provideCodeActions(
        { uri: unchecked, languageId: "css" },
        d.range,
        { diagnostics: [d] },
      ),
    ).toEqual([])
  })

  it("reports nothing while the setting is off or unknown, and clears what it reported", async () => {
    stub.settings.global.hardcodedValues = "warning"
    const { doc } = stub.openDocument("/ws/site.css", CSS, "css")
    await waitFor(
      () => (published("/ws/site.css")?.length ?? 0) > 0,
      "the check",
    )
    stub.settings.global.hardcodedValues = "loud"
    stub.emit("onDidChangeConfiguration", {
      affectsConfiguration: (s: string) => s === "tokenAtlas",
    })
    await waitFor(() => published("/ws/site.css") === undefined, "cleared")

    stub.settings.global.hardcodedValues = "warning"
    stub.emit("onDidOpenTextDocument", doc)
    await waitFor(() => published("/ws/site.css") !== undefined, "rechecked")
    delete stub.settings.global.hardcodedValues
    stub.emit("onDidOpenTextDocument", doc)
    await waitFor(() => published("/ws/site.css") === undefined, "off")
  })

  it("is silent in a workspace without token files", async () => {
    stub.disk.clear()
    invalidateWorkspaceIndex()
    stub.settings.global.hardcodedValues = "warning"
    stub.openDocument("/ws/site.css", CSS, "css")
    await settle()
    expect(published("/ws/site.css")).toBeUndefined()
  })

  it("publishes an empty list for a stylesheet with no literal a token matches", async () => {
    stub.settings.global.hardcodedValues = "warning"
    stub.openDocument("/ws/site.css", ".a { padding: 3px; }\n", "css")
    await waitFor(() => published("/ws/site.css") !== undefined, "the check")
    expect(published("/ws/site.css")).toEqual([])
  })

  it("reads rem against the document's folder's root font size", async () => {
    stub.settings.global.hardcodedValues = "warning"
    const { doc } = stub.openDocument(
      "/ws/site.css",
      ".a { margin: 1rem; }\n",
      "css",
    )
    await waitFor(() => published("/ws/site.css") !== undefined, "the check")
    expect(published("/ws/site.css")).toEqual([])
    stub.settings.folders["/ws"] = { rootFontSize: 20 }
    stub.emit("onDidOpenTextDocument", doc)
    await waitFor(
      () => (published("/ws/site.css")?.length ?? 0) > 0,
      "1rem matched at a 20px root",
    )
    expect(published("/ws/site.css")![0].message).toBe(
      "1rem matches token space",
    )
  })

  it("checks only a stylesheet that belongs in the Problems panel", async () => {
    stub.settings.global.hardcodedValues = "warning"
    stub.openDocument("/ws/data.json", '{ "margin": "20px" }', "json")
    const uri = stub.Uri.file("/elsewhere/site.css")
    Object.defineProperty(uri, "scheme", { value: "git" })
    stub.emit("onDidOpenTextDocument", {
      uri,
      languageId: "css",
      isClosed: false,
      getText: () => CSS,
      positionAt: (o: number) => new stub.Position(0, o),
    })
    await settle()
    expect(stub.collections.get("token-atlas-hardcoded")!.size).toBe(0)
  })

  it("publishes nothing for a stylesheet closed while its prefix was learned", async () => {
    stub.settings.global.hardcodedValues = "warning"
    await buildWorkspaceIndex()
    // Open for the first look, closed by the second.
    let looks = 0
    const doc = {
      uri: stub.Uri.file("/ws/site.css"),
      languageId: "css",
      get isClosed() {
        return looks++ > 0
      },
      getText: () => CSS,
      positionAt: (o: number) => new stub.Position(0, o),
    }
    stub.emit("onDidOpenTextDocument", doc)
    await settle()
    expect(looks).toBe(2)
    expect(published("/ws/site.css")).toBeUndefined()
  })

  it("rechecks once typing pauses, on a token change, and clears on close", async () => {
    stub.settings.global.hardcodedValues = "warning"
    const editor = stub.openDocument("/ws/site.css", ".a {}\n", "css")
    await waitFor(() => published("/ws/site.css") !== undefined, "the check")
    expect(published("/ws/site.css")).toEqual([])
    editor.edit(".a { margin: 2")
    editor.edit(".a { margin: 20px; }\n")
    // Typing in another language schedules nothing.
    stub.openDocument("/ws/notes.md", "x", "markdown").edit("y")
    await waitFor(
      () => published("/ws/site.css")?.length === 1,
      "the recheck after typing",
    )

    stub.disk.set(
      "/ws/more.json",
      JSON.stringify({
        gap: { $type: "dimension", $value: { value: 4, unit: "px" } },
      }),
    )
    editor.edit(".a { margin: 20px; gap: 4px; }\n")
    invalidateWorkspaceIndex()
    await waitFor(
      () => published("/ws/site.css")?.length === 2,
      "the recheck after the index changed",
    )

    editor.close()
    expect(published("/ws/site.css")).toBeUndefined()
  })

  it("ignores a configuration change outside tokenAtlas, and a dispose stops a pending check", async () => {
    stub.settings.global.hardcodedValues = "warning"
    const editor = stub.openDocument("/ws/site.css", ".a {}\n", "css")
    await waitFor(() => published("/ws/site.css") !== undefined, "the check")
    stub.emit("onDidChangeConfiguration", { affectsConfiguration: () => false })
    editor.edit(".a { margin: 20px; }\n")
    const read = vi.spyOn(editor.doc, "getText")
    for (const d of context.subscriptions) d.dispose()
    context.subscriptions = []
    await sleep(300)
    expect(read).not.toHaveBeenCalled()
  })
})
