/**
 * Activation (`src/extension.ts`): everything registers against the stub, the
 * `tokenAtlas.isTokenDocument` context key follows the active editor, and
 * "Open in Token Atlas" opens the file it is given, else the active one.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("vscode", () => import("./vscode-stub"))

import * as stub from "./vscode-stub"
import { activate, deactivate } from "../../src/extension"
import { TokenEditorProvider } from "../../src/host/tokenEditorProvider"
import { codeSwatches } from "../../src/host/codeColorSwatches"
import { setAliasNotice } from "../../src/host/rename"
import { setMenuDeletePrompt } from "../../src/host/editorMenu"
import { setDeletePrompt, setRemovalPrompt } from "../../src/host/deprecate"
import { invalidateWorkspaceIndex } from "../../src/host/workspaceIndex"

const TOKENS = '{"color":{"$type":"color","ink":{"$value":"#000000"}}}'

const flush = async () => {
  for (let i = 0; i < 20; i++) await new Promise(r => setImmediate(r))
}

let calls: Array<[string, ...unknown[]]>
let subscriptions: Array<{ dispose(): unknown }>
const globalState = new Map<string, unknown>()

function start() {
  return activate({
    subscriptions,
    extensionUri: stub.Uri.file("/ext"),
    globalStorageUri: stub.Uri.file("/storage"),
    globalState: {
      get: (key: string) => globalState.get(key),
      update: async (key: string, value: unknown) =>
        globalState.set(key, value),
    },
    workspaceState: { get: () => undefined, update: async () => {} },
  } as never)
}

beforeEach(() => {
  stub.reset()
  invalidateWorkspaceIndex()
  globalState.clear()
  subscriptions = []
  calls = []
  const execute = stub.commands.executeCommand
  vi.spyOn(stub.commands, "executeCommand").mockImplementation(
    async (id: string, ...args: unknown[]) => {
      calls.push([id, ...args])
      return execute(id, ...args)
    },
  )
})

afterEach(async () => {
  await flush()
  for (const s of subscriptions) s.dispose()
  vi.restoreAllMocks()
  Object.assign(stub.window, { activeTextEditor: undefined })
})

const contextKey = () =>
  calls
    .filter(
      ([id, key]) =>
        id === "setContext" && key === "tokenAtlas.isTokenDocument",
    )
    .map(c => c[2])

describe("activate", () => {
  it("registers everything and hands the integration tests their hooks", async () => {
    const hooks = start()
    expect(subscriptions.length).toBeGreaterThan(30)
    expect(hooks.tokenTree.view).toBe(stub.treeViews[0])
    expect(hooks.tokenEditor.receive).toBe(TokenEditorProvider.receive)
    expect(hooks.tokenEditor.scopeOf).toBe(TokenEditorProvider.scopeOf)
    expect(hooks.tokenEditor.columnWidths()).toBeUndefined()
    globalState.set(TokenEditorProvider.columnWidthsKey, { name: 120 })
    expect(hooks.tokenEditor.columnWidths()).toEqual({ name: 120 })
    expect(hooks.codeSwatches).toBe(codeSwatches)
    expect(hooks.setRemovalPrompt).toBe(setRemovalPrompt)
    expect(hooks.setDeletePrompt).toBe(setDeletePrompt)
    expect(hooks.setMenuDeletePrompt).toBe(setMenuDeletePrompt)
    expect(hooks.setAliasNotice).toBe(setAliasNotice)
    expect(deactivate()).toBeUndefined()
  })

  it("opens the first-run guide's example, copied into its own storage", async () => {
    stub.disk.set("/ext/examples/02-tiered/tokens.json", TOKENS)
    start()
    await stub.commands.executeCommand("tokenAtlas.openExample", "table")
    expect(stub.disk.get("/storage/example.tokens.json")).toBe(TOKENS)
  })

  it("sets the token-document context key as the active editor changes", async () => {
    start()
    expect(contextKey()).toEqual([false])
    const tokens = stub.openDocument("/ws/a.tokens.json", TOKENS).doc
    const plain = stub.openDocument("/ws/package.json", '{"name":"x"}').doc
    stub.emit("onDidChangeActiveTextEditor", { document: tokens })
    stub.emit("onDidChangeActiveTextEditor", { document: plain })
    stub.emit("onDidChangeActiveTextEditor", undefined)
    expect(contextKey()).toEqual([false, true, false, false])
  })

  it("rechecks when the active document is edited, not another one", async () => {
    const { doc, edit } = stub.openDocument("/ws/a.json", '{"name":"x"}')
    const other = stub.openDocument("/ws/b.json", "{}")
    Object.assign(stub.window, { activeTextEditor: { document: doc } })
    start()
    expect(contextKey()).toEqual([false])
    other.edit('{"a":{"$value":1}}')
    expect(contextKey()).toEqual([false])
    edit(TOKENS)
    expect(contextKey()).toEqual([false, true])
  })
})

describe("tokenAtlas.openCurrent", () => {
  const openWith = () => calls.filter(([id]) => id === "vscode.openWith")

  it("opens the file the editor-title button passes", async () => {
    start()
    const uri = stub.Uri.file("/ws/a.tokens.json")
    await stub.commands.executeCommand("tokenAtlas.openCurrent", uri)
    expect(openWith()).toEqual([
      ["vscode.openWith", uri, TokenEditorProvider.viewType],
    ])
  })

  it("opens the active editor's file from the palette", async () => {
    const { doc } = stub.openDocument("/ws/a.tokens.json", TOKENS)
    Object.assign(stub.window, { activeTextEditor: { document: doc } })
    start()
    await stub.commands.executeCommand("tokenAtlas.openCurrent", "not a uri")
    expect(openWith()).toEqual([
      ["vscode.openWith", doc.uri, TokenEditorProvider.viewType],
    ])
  })

  it("asks for a token file when there is none to open", async () => {
    start()
    await stub.commands.executeCommand("tokenAtlas.openCurrent")
    expect(openWith()).toEqual([])
    expect(stub.shown).toContain(
      "Open a JSON token file first, then run this command.",
    )
  })
})
