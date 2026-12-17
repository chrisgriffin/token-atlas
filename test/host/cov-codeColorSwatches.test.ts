/**
 * Color swatches before each use of a color token in code
 * (`codeColorSwatches.ts`), against the stand-in `vscode` module: which uses
 * get one, in what color, and which events redraw them.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("vscode", () => import("./vscode-stub"))

import * as stub from "./vscode-stub"
import {
  codeSwatches,
  registerCodeColorSwatches,
} from "../../src/host/codeColorSwatches"
import {
  invalidateWorkspaceIndex,
  setActiveSet,
} from "../../src/host/workspaceIndex"

const TOKENS = JSON.stringify({
  color: {
    $type: "color",
    brand: { $value: "#ff0000" },
    link: { $value: "{color.brand}" },
  },
  size: { gap: { $type: "number", $value: 4 } },
})

const CSS =
  ".a { color: var(--color-brand); border-color: var(--color-link); gap: var(--size-gap); }"

/** An editor on screen showing `doc`, recording what it was decorated with. */
function show(doc: stub.StubDocument) {
  const setDecorations = vi.fn()
  const editor = { document: doc, setDecorations }
  stub.window.visibleTextEditors.push(editor)
  return editor
}

async function waitFor(check: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 200; i++) {
    if (check()) return
    await new Promise(r => setTimeout(r, 5))
  }
  throw new Error(`timed out waiting for ${what}`)
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

let context: { subscriptions: Array<{ dispose(): unknown }> }

beforeEach(() => {
  stub.reset()
  stub.disk.set("/ws/colors.json", TOKENS)
  setActiveSet([])
  invalidateWorkspaceIndex()
  context = { subscriptions: [] }
})

afterEach(() => {
  for (const s of context.subscriptions) s.dispose()
})

describe("code color swatches", () => {
  it("puts a swatch before each color token used, in its resolved color", async () => {
    const css = stub.openDocument("/ws/site.css", CSS, "css")
    const editor = show(css.doc)
    registerCodeColorSwatches(context as never)
    await waitFor(() => editor.setDecorations.mock.calls.length > 0, "a draw")
    const [type, options] = editor.setDecorations.mock.calls[0]
    expect(type.options.before.borderColor).toEqual(
      new stub.ThemeColor("editorWidget.border"),
    )
    const at = (needle: string) => CSS.indexOf(needle)
    expect(options).toEqual([
      {
        range: new stub.Range(
          0,
          at("--color-brand"),
          0,
          at("--color-brand") + "--color-brand".length,
        ),
        renderOptions: { before: { backgroundColor: "#ff0000" } },
      },
      {
        range: new stub.Range(
          0,
          at("--color-link"),
          0,
          at("--color-link") + "--color-link".length,
        ),
        renderOptions: { before: { backgroundColor: "#ff0000" } },
      },
    ])
    expect(codeSwatches(css.doc.uri as never).map(s => s.color)).toEqual([
      "#ff0000",
      "#ff0000",
    ])
  })

  it("puts no swatch before an alias that resolves to nothing, typed or not", async () => {
    stub.disk.set(
      "/ws/broken.json",
      JSON.stringify({
        broken: { $type: "color", $value: "{nowhere}" },
        loose: { $value: "{nowhere}" },
      }),
    )
    invalidateWorkspaceIndex()
    const text = ".a { color: var(--broken); background: var(--loose); }"
    const css = stub.openDocument("/ws/site.css", text, "css")
    const editor = show(css.doc)
    registerCodeColorSwatches(context as never)
    await waitFor(() => editor.setDecorations.mock.calls.length > 0, "a draw")
    expect(editor.setDecorations.mock.calls[0][1]).toEqual([])
  })

  it("leaves a document that is not code alone", async () => {
    const json = stub.openDocument("/ws/colors.json", TOKENS)
    const editor = show(json.doc)
    registerCodeColorSwatches(context as never)
    await sleep(20)
    expect(editor.setDecorations).not.toHaveBeenCalled()
    expect(codeSwatches(json.doc.uri as never)).toEqual([])
  })

  it("draws nothing when turned off", async () => {
    stub.settings.global.codeColorSwatches = false
    const css = stub.openDocument("/ws/site.css", CSS, "css")
    const editor = show(css.doc)
    registerCodeColorSwatches(context as never)
    await waitFor(() => editor.setDecorations.mock.calls.length > 0, "a draw")
    expect(editor.setDecorations.mock.calls[0][1]).toEqual([])
  })

  it("draws nothing when the workspace has no tokens", async () => {
    stub.disk.clear()
    invalidateWorkspaceIndex()
    const css = stub.openDocument("/ws/site.css", CSS, "css")
    const editor = show(css.doc)
    registerCodeColorSwatches(context as never)
    await waitFor(() => editor.setDecorations.mock.calls.length > 0, "a draw")
    expect(editor.setDecorations.mock.calls[0][1]).toEqual([])
  })

  it("redraws an edited document once typing pauses, and only its own editors", async () => {
    const css = stub.openDocument("/ws/site.css", ".a {}", "css")
    const other = stub.openDocument("/ws/other.css", ".b {}", "css")
    const editor = show(css.doc)
    const otherEditor = show(other.doc)
    registerCodeColorSwatches(context as never)
    await waitFor(() => editor.setDecorations.mock.calls.length === 1, "a draw")
    await waitFor(() => otherEditor.setDecorations.mock.calls.length === 1, "")
    css.edit(".a { color: var(--color-brand); }")
    css.edit(CSS)
    await sleep(100)
    expect(editor.setDecorations).toHaveBeenCalledTimes(1)
    await waitFor(
      () => editor.setDecorations.mock.calls.length === 2,
      "the redraw after the pause",
    )
    expect(editor.setDecorations.mock.calls[1][1]).toHaveLength(2)
    expect(otherEditor.setDecorations).toHaveBeenCalledTimes(1)
  })

  it("ignores an edit to a document that is not code", async () => {
    const json = stub.openDocument("/ws/notes.json", "{}")
    const editor = show(json.doc)
    registerCodeColorSwatches(context as never)
    json.edit('{ "a": 1 }')
    await sleep(300)
    expect(editor.setDecorations).not.toHaveBeenCalled()
  })

  it("forgets a closed document's swatches", async () => {
    const css = stub.openDocument("/ws/site.css", CSS, "css")
    const editor = show(css.doc)
    registerCodeColorSwatches(context as never)
    await waitFor(() => editor.setDecorations.mock.calls.length > 0, "a draw")
    expect(codeSwatches(css.doc.uri as never)).toHaveLength(2)
    css.close()
    expect(codeSwatches(css.doc.uri as never)).toEqual([])
  })

  it("redraws on a tokenAtlas setting change, the editors changing, or the index invalidating", async () => {
    const css = stub.openDocument("/ws/site.css", CSS, "css")
    const editor = show(css.doc)
    registerCodeColorSwatches(context as never)
    await waitFor(() => editor.setDecorations.mock.calls.length === 1, "a draw")

    stub.emit("onDidChangeConfiguration", {
      affectsConfiguration: (s: string) => s === "editor",
    })
    await sleep(20)
    expect(editor.setDecorations).toHaveBeenCalledTimes(1)

    stub.emit("onDidChangeConfiguration", {
      affectsConfiguration: (s: string) => s === "tokenAtlas",
    })
    await waitFor(() => editor.setDecorations.mock.calls.length === 2, "")

    stub.emit("onDidChangeVisibleTextEditors", stub.window.visibleTextEditors)
    await waitFor(() => editor.setDecorations.mock.calls.length === 3, "")

    invalidateWorkspaceIndex()
    await waitFor(() => editor.setDecorations.mock.calls.length === 4, "")
  })

  it("cancels a pending redraw when disposed", async () => {
    const css = stub.openDocument("/ws/site.css", ".a {}", "css")
    const editor = show(css.doc)
    registerCodeColorSwatches(context as never)
    await waitFor(() => editor.setDecorations.mock.calls.length === 1, "a draw")
    css.edit(CSS)
    for (const s of context.subscriptions) s.dispose()
    context.subscriptions = []
    await sleep(300)
    expect(editor.setDecorations).toHaveBeenCalledTimes(1)
  })
})
