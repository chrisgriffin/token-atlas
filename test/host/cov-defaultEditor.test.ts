/**
 * `tokenAtlas.defaultEditor` (`src/host/defaultEditor.ts`): with "visual", a
 * token document that opens as text is reopened in the Token Editor, its
 * clean text tab closed; "Reopen Editor With… → Text Editor" sticks until the
 * file is closed.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("vscode", () => import("./vscode-stub"))

import * as stub from "./vscode-stub"
import {
  defaultsToVisual,
  openInVisualEditor,
  registerDefaultEditor,
} from "../../src/host/defaultEditor"
import { TokenEditorProvider } from "../../src/host/tokenEditorProvider"
import { invalidateWorkspaceIndex } from "../../src/host/workspaceIndex"

const TOKENS = '{"color":{"$type":"color","ink":{"$value":"#000000"}}}'
const VIEW = TokenEditorProvider.viewType

const flush = async () => {
  for (let i = 0; i < 10; i++) await new Promise(r => setImmediate(r))
}

let openWith: Array<unknown[]>
beforeEach(() => {
  stub.reset()
  invalidateWorkspaceIndex()
  openWith = []
  vi.spyOn(stub.commands, "executeCommand").mockImplementation(
    async (id: string, ...args: unknown[]) => {
      if (id === "vscode.openWith") openWith.push(args)
      return undefined
    },
  )
})

afterEach(() => {
  vi.restoreAllMocks()
  Object.assign(stub.window, { activeTextEditor: undefined })
})

const textTab = (path: string, isDirty = false) => ({
  input: new stub.TabInputText(stub.Uri.file(path)),
  isDirty,
})

describe("defaultsToVisual", () => {
  it("reads the setting for the file's folder", () => {
    expect(defaultsToVisual(stub.Uri.file("/ws/a.json") as never)).toBe(false)
    stub.settings.global.defaultEditor = "visual"
    expect(defaultsToVisual(stub.Uri.file("/ws/a.json") as never)).toBe(true)
  })
})

describe("openInVisualEditor", () => {
  it("opens the Token Editor and closes only the file's clean text tabs", async () => {
    const uri = stub.Uri.file("/ws/a.tokens.json")
    const clean = textTab("/ws/a.tokens.json")
    const dirty = textTab("/ws/a.tokens.json", true)
    const other = textTab("/ws/b.tokens.json")
    const custom = { input: new stub.TabInputCustom(uri, VIEW), isDirty: false }
    stub.tabs.push(clean, dirty, other, custom)
    await openInVisualEditor(uri as never)
    expect(openWith).toEqual([[uri, VIEW]])
    expect(stub.closedTabs).toEqual([clean])
  })

  it("closes nothing when no text tab shows the file", async () => {
    const uri = stub.Uri.file("/ws/a.tokens.json")
    await openInVisualEditor(uri as never)
    expect(openWith).toEqual([[uri, VIEW]])
    expect(stub.closedTabs).toEqual([])
  })
})

describe("registerDefaultEditor", () => {
  const register = () => {
    const subscriptions: unknown[] = []
    registerDefaultEditor({ subscriptions } as never)
    return subscriptions
  }
  const opened = (...tabs: unknown[]) =>
    stub.emit("onDidChangeTabs", { opened: tabs, closed: [], changed: [] })

  it("swaps the editor already active at startup", async () => {
    stub.settings.global.defaultEditor = "visual"
    stub.disk.set("/ws/a.tokens.json", TOKENS)
    const uri = stub.Uri.file("/ws/a.tokens.json")
    Object.assign(stub.window, { activeTextEditor: { document: { uri } } })
    expect(register()).toHaveLength(1)
    await flush()
    expect(openWith).toEqual([[uri, VIEW]])
  })

  it("swaps a token document that opens as text", async () => {
    stub.settings.global.defaultEditor = "visual"
    stub.disk.set("/ws/a.json", TOKENS)
    register()
    opened(textTab("/ws/a.json"))
    await flush()
    expect(openWith).toEqual([[stub.Uri.file("/ws/a.json"), VIEW]])
  })

  it("leaves text alone when the setting is not visual", async () => {
    stub.disk.set("/ws/a.json", TOKENS)
    register()
    opened(textTab("/ws/a.json"))
    await flush()
    expect(openWith).toEqual([])
  })

  it("leaves untitled, unreadable, non-token and non-text tabs alone", async () => {
    stub.settings.global.defaultEditor = "visual"
    stub.disk.set("/ws/package.json", '{"name":"x"}')
    register()
    const untitled = {
      input: new stub.TabInputText(
        Object.assign(stub.Uri.file("Untitled-1"), { scheme: "untitled" }),
      ),
      isDirty: false,
    }
    opened(
      untitled,
      textTab("/ws/missing.json"),
      textTab("/ws/package.json"),
      { input: new stub.TabInputCustom(stub.Uri.file("/ws/a.json"), VIEW) },
      { input: undefined },
    )
    await flush()
    expect(openWith).toEqual([])
  })

  it("keeps text the user reopened as text, until the file is closed", async () => {
    stub.settings.global.defaultEditor = "visual"
    stub.disk.set("/ws/a.json", TOKENS)
    const uri = stub.Uri.file("/ws/a.json")
    register()
    // Reopen With… → Text Editor: the Token Atlas tab closes as text opens.
    stub.emit("onDidChangeTabs", {
      opened: [textTab("/ws/a.json")],
      closed: [
        { input: new stub.TabInputCustom(uri, VIEW) },
        // Another extension's custom editor closing is no such choice.
        { input: new stub.TabInputCustom(stub.Uri.file("/ws/b.json"), "x.y") },
      ],
      changed: [],
    })
    await flush()
    expect(openWith).toEqual([])
    expect(TokenEditorProvider.prefersText(uri as never)).toBe(true)

    // Opening it again as text, while still preferred: stays text.
    opened(textTab("/ws/a.json"))
    await flush()
    expect(openWith).toEqual([])

    // Closing the text tab forgets the choice; the next open swaps.
    stub.emit("onDidChangeTabs", {
      opened: [],
      closed: [textTab("/ws/a.json")],
      changed: [],
    })
    expect(TokenEditorProvider.prefersText(uri as never)).toBe(false)
    opened(textTab("/ws/a.json"))
    await flush()
    expect(openWith).toEqual([[uri, VIEW]])
  })
})
