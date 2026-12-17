/**
 * The Tokens panel (`src/host/tokenTree.ts`): every token file as a root,
 * its groups and tokens beneath, the file in view expanded; following the
 * active editor and the visual editor's tabs; and the two click commands,
 * scope-to-group and reveal-token.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("vscode", () => import("./vscode-stub"))

import * as stub from "./vscode-stub"
import { findGroup, registerTokenTree } from "../../src/host/tokenTree"
import { TokenEditorProvider } from "../../src/host/tokenEditorProvider"
import {
  invalidateWorkspaceIndex,
  setActiveSet,
} from "../../src/host/workspaceIndex"
import type { GroupNode } from "../../src/core"

const COLORS = "/ws/colors.tokens.json"
const COLORS_TEXT = JSON.stringify({
  color: {
    $type: "color",
    ink: { $value: "#000000" },
    alias: { $value: "{color.ink}" },
    nested: { deep: { $value: "#ffffff" } },
  },
  odd: { $type: "weird", $value: 1 },
  plain: { $value: 2 },
})
const BUTTONS = "/ws/ui/buttons.tokens.json"
const BUTTONS_TEXT = JSON.stringify({
  button: { $type: "color", bg: { $value: "{color.ink}" } },
  danger: { $extends: "{button}" },
})
const EMPTY = "/ws/empty.tokens.json"
const VIEW = TokenEditorProvider.viewType

type Item = { uri: stub.Uri; node?: { name: string; path: string[] } }
type Provider = {
  getChildren(item?: Item): Item[]
  getParent(item: Item): Item | undefined
  getTreeItem(item: Item): stub.TreeItem
  onDidChangeTreeData(listener: () => void): unknown
}

const flush = async () => {
  for (let i = 0; i < 40; i++) await new Promise(r => setImmediate(r))
}

let subscriptions: Array<{ dispose(): unknown }>
let executed: string[]

async function register() {
  const handle = registerTokenTree({ subscriptions } as never)
  await flush()
  return {
    provider: handle.provider as unknown as Provider,
    view: handle.view as unknown as stub.StubTreeView,
  }
}

const file = (path: string): Item => ({ uri: stub.Uri.file(path) })
const labels = (items: Item[]) => items.map(i => i.node?.name ?? i.uri.path)

beforeEach(() => {
  stub.reset()
  setActiveSet([])
  stub.disk.set(COLORS, COLORS_TEXT)
  stub.disk.set(BUTTONS, BUTTONS_TEXT)
  invalidateWorkspaceIndex()
  subscriptions = []
  executed = []
  const execute = stub.commands.executeCommand
  vi.spyOn(stub.commands, "executeCommand").mockImplementation(
    async (id: string, ...args: unknown[]) => {
      if (!id.startsWith("tokenAtlas.") || id === "tokenAtlas.tokens.focus")
        executed.push(id)
      return execute(id, ...args)
    },
  )
})

afterEach(() => {
  for (const s of subscriptions) s.dispose()
  vi.restoreAllMocks()
  vi.useRealTimers()
  Object.assign(stub.window, { activeTextEditor: undefined })
})

describe("the tree", () => {
  it("lists every token file by path, with a total in the header", async () => {
    const { provider, view } = await register()
    expect(view.id).toBe("tokenAtlas.tokens")
    expect(view.treeDataProvider).toBe(provider)
    expect(labels(provider.getChildren())).toEqual([COLORS, BUTTONS])
    expect(view.description).toBe("7 tokens")
    expect(subscriptions).toHaveLength(7)
  })

  it("says 1 token, singular", async () => {
    stub.disk.clear()
    stub.disk.set(COLORS, '{"a":{"$value":1}}')
    invalidateWorkspaceIndex()
    const { view } = await register()
    expect(view.description).toBe("1 token")
  })

  it("expands into groups and tokens, and walks back up", async () => {
    const { provider } = await register()
    const root = file(COLORS)
    const top = provider.getChildren(root)
    expect(labels(top)).toEqual(["color", "odd", "plain"])
    const color = provider.getChildren(top[0])
    expect(labels(color)).toEqual(["ink", "alias", "nested"])
    expect(provider.getChildren(color[0])).toEqual([])
    const deep = provider.getChildren(color[2])[0]
    expect(provider.getParent(deep)).toEqual({
      uri: root.uri,
      node: expect.objectContaining({ path: ["color", "nested"] }),
    })
    expect(provider.getParent(top[0])).toEqual({ uri: root.uri })
    expect(provider.getParent(root)).toBeUndefined()
    // A group gone from the file since: up to the file.
    const stale = { uri: root.uri, node: { name: "x", path: ["gone", "x"] } }
    expect(provider.getParent(stale as Item)).toEqual({ uri: root.uri })
  })

  it("draws a file: its folder, count, and whether it is active", async () => {
    const { provider } = await register()
    const colors = provider.getTreeItem(file(COLORS))
    expect(colors).toMatchObject({
      label: stub.Uri.file(COLORS),
      collapsibleState: stub.TreeItemCollapsibleState.Collapsed,
      id: stub.Uri.file(COLORS).toString(),
      contextValue: "tokenAtlasFile",
      description: "5",
      tooltip: undefined,
      command: {
        command: "tokenAtlas.scopeToGroup",
        title: "Open in the token editor",
        arguments: [stub.Uri.file(COLORS), []],
      },
    })
    expect(provider.getTreeItem(file(BUTTONS)).description).toBe("ui · 2")

    setActiveSet([stub.Uri.file(BUTTONS).toString()])
    const inactive = provider.getTreeItem(file(COLORS))
    expect(inactive.description).toBe("5 · inactive")
    expect((inactive.tooltip as stub.MarkdownString).value).toBe(
      "Not in the active token set: references elsewhere do not resolve against this file.",
    )
    // A file the tree does not know: no folder, no count.
    expect(provider.getTreeItem(file("/ws/unknown.json")).description).toBe(
      "inactive",
    )
  })

  it("expands the only file", async () => {
    stub.disk.delete(BUTTONS)
    invalidateWorkspaceIndex()
    const { provider } = await register()
    expect(provider.getTreeItem(file(COLORS)).collapsibleState).toBe(
      stub.TreeItemCollapsibleState.Expanded,
    )
  })

  it("draws groups and tokens", async () => {
    const { provider } = await register()
    const top = provider.getChildren(file(COLORS))
    const group = provider.getTreeItem(top[0])
    expect(group).toMatchObject({
      label: "color",
      collapsibleState: stub.TreeItemCollapsibleState.Collapsed,
      id: `${stub.Uri.file(COLORS).toString()}#["color"]`,
      contextValue: "tokenAtlasGroup",
      iconPath: new stub.ThemeIcon("folder"),
      description: "3",
      command: {
        command: "tokenAtlas.scopeToGroup",
        title: "Show this group",
        arguments: [stub.Uri.file(COLORS), ["color"]],
      },
    })
    const [ink, alias] = provider.getChildren(top[0])
    expect(provider.getTreeItem(ink)).toMatchObject({
      label: "ink",
      collapsibleState: stub.TreeItemCollapsibleState.None,
      contextValue: "tokenAtlasToken",
      iconPath: new stub.ThemeIcon("symbol-color"),
      description: "#000000",
      tooltip: new stub.MarkdownString("`color.ink` · color"),
      command: {
        command: "tokenAtlas.revealToken",
        title: "Reveal token",
        arguments: [stub.Uri.file(COLORS), ["color", "ink"]],
      },
    })
    expect(provider.getTreeItem(alias).description).toBe("{color.ink}")
    // A $type outside DTCG's list, or none: the plain icon.
    expect(provider.getTreeItem(top[1]).iconPath).toEqual(
      new stub.ThemeIcon("symbol-field"),
    )
    const plain = provider.getTreeItem(top[2])
    expect(plain.iconPath).toEqual(new stub.ThemeIcon("symbol-field"))
    expect((plain.tooltip as stub.MarkdownString).value).toBe("`plain`")
  })

  it("describes a null $value as nothing", async () => {
    stub.disk.set(EMPTY, '{"nil":{"$value":null}}')
    invalidateWorkspaceIndex()
    const { provider } = await register()
    const nil = provider.getChildren(file(EMPTY))[0]
    expect(provider.getTreeItem(nil).description).toBe("")
  })

  it("says where a token a group has through $extends came from", async () => {
    const { provider } = await register()
    const danger = provider.getChildren(file(BUTTONS))[1]
    const bg = provider.getChildren(danger)[0]
    expect(
      (provider.getTreeItem(bg).tooltip as stub.MarkdownString).value,
    ).toBe("`danger.bg` · color  \nInherited from `button.bg` ($extends)")
  })

  it("shows the open token file even outside the include globs, and expands it", async () => {
    const outside = stub.openDocument("/elsewhere/x.tokens.json", "{}").doc
    Object.assign(stub.window, { activeTextEditor: { document: outside } })
    const { provider } = await register()
    const roots = provider.getChildren()
    expect(labels(roots)).toContain("/elsewhere/x.tokens.json")
    expect(
      provider.getTreeItem(file("/elsewhere/x.tokens.json")).collapsibleState,
    ).toBe(stub.TreeItemCollapsibleState.Expanded)
  })

  it("lists a file nested too deep to parse, with nothing under it", async () => {
    const n = 5000
    const text = '{"a":'.repeat(n) + "1" + "}".repeat(n)
    const deep = stub.openDocument("/elsewhere/deep.tokens.json", text).doc
    Object.assign(stub.window, { activeTextEditor: { document: deep } })
    const { provider, view } = await register()
    const item = file("/elsewhere/deep.tokens.json")
    expect(provider.getChildren(item)).toEqual([])
    // Its folder, and no count.
    expect(provider.getTreeItem(item).description).toBe("/elsewhere")
    expect(view.description).toBe("7 tokens")
  })
})

describe("findGroup", () => {
  it("walks groups only", () => {
    const leaf = { kind: "token", name: "a", path: ["a"] }
    const root = {
      kind: "group",
      name: "",
      path: [],
      children: [leaf],
    } as unknown as GroupNode
    expect(findGroup(root, [])).toBe(root)
    expect(findGroup(root, ["a"])).toBeUndefined()
    expect(findGroup(undefined, ["a"])).toBeUndefined()
  })
})

describe("the file in view", () => {
  it("is the active text editor's token document", async () => {
    const { doc } = stub.openDocument(BUTTONS, BUTTONS_TEXT)
    Object.assign(stub.window, { activeTextEditor: { document: doc } })
    const { provider } = await register()
    expect(provider.getTreeItem(file(BUTTONS)).collapsibleState).toBe(
      stub.TreeItemCollapsibleState.Expanded,
    )
  })

  it("is the visual editor's document, the active tab first", async () => {
    const other = stub.openDocument("/ws/app.ts", "x", "typescript").doc
    Object.assign(stub.window, { activeTextEditor: { document: other } })
    const tab = (path: string, viewType = VIEW) => ({
      input: new stub.TabInputCustom(stub.Uri.file(path), viewType),
      isDirty: false,
    })
    stub.window.tabGroups.activeTabGroup.activeTab = tab("/ws/missing.json")
    stub.tabs.push(
      { input: new stub.TabInputText(stub.Uri.file(COLORS)), isDirty: false },
      tab(COLORS, "other.editor"),
      tab(BUTTONS),
    )
    const { provider } = await register()
    expect(provider.getTreeItem(file(BUTTONS)).collapsibleState).toBe(
      stub.TreeItemCollapsibleState.Expanded,
    )
    expect(provider.getTreeItem(file(COLORS)).collapsibleState).toBe(
      stub.TreeItemCollapsibleState.Collapsed,
    )
  })

  it("is none when nothing in view is a token file", async () => {
    const other = stub.openDocument("/ws/app.ts", "x", "typescript").doc
    Object.assign(stub.window, { activeTextEditor: { document: other } })
    const { provider } = await register()
    expect(
      provider.getChildren().map(i => provider.getTreeItem(i).collapsibleState),
    ).toEqual([
      stub.TreeItemCollapsibleState.Collapsed,
      stub.TreeItemCollapsibleState.Collapsed,
    ])
  })

  it("is the text editor if it turned into a token file while tabs were read", async () => {
    // Typing `"$value"` into a plain JSON file while the panel looks for a
    // visual editor makes it a token document by the time the search ends.
    let reads = 0
    const turning = {
      uri: stub.Uri.file("/ws/new.json"),
      languageId: "json",
      getText: () => (reads++ === 0 ? "{}" : '{"a":{"$value":1}}'),
    }
    Object.assign(stub.window, { activeTextEditor: { document: turning } })
    stub.window.tabGroups.activeTabGroup.activeTab = {
      input: new stub.TabInputCustom(stub.Uri.file("/ws/missing.json"), VIEW),
      isDirty: false,
    }
    const { provider } = await register()
    expect(labels(provider.getChildren())).toContain("/ws/new.json")
  })
})

describe("following the workspace", () => {
  it("refreshes a pause after the editor, the tabs or the index change", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
    const { provider } = await register()
    const changed = vi.fn()
    provider.onDidChangeTreeData(changed)
    stub.emit("onDidChangeActiveTextEditor", undefined)
    stub.emit("onDidChangeTabs", { opened: [], closed: [], changed: [] })
    stub.disk.set("/ws/more.tokens.json", '{"z":{"$value":1}}')
    invalidateWorkspaceIndex()
    expect(changed).not.toHaveBeenCalled()
    vi.advanceTimersByTime(250)
    await flush()
    expect(changed).toHaveBeenCalledTimes(1)
    expect(labels(provider.getChildren())).toContain("/ws/more.tokens.json")
  })

  it("brings the panel out with a visual editor, handing focus back", async () => {
    const { view } = await register()
    const uri = stub.Uri.file(COLORS)
    stub.emit("onDidChangeTabs", {
      opened: [
        { input: new stub.TabInputText(uri) },
        { input: new stub.TabInputCustom(uri, VIEW) },
      ],
      closed: [],
      changed: [],
    })
    await flush()
    expect(executed).toEqual([
      "tokenAtlas.tokens.focus",
      "workbench.action.focusActiveEditorGroup",
    ])
    expect(view.reveals).toEqual([
      {
        item: { uri, node: expect.objectContaining({ name: "color" }) },
        options: { focus: false, select: false },
      },
    ])
  })

  it("reveals without the focus bounce when the panel is showing", async () => {
    const { view } = await register()
    view.visible = true
    const uri = stub.Uri.file(EMPTY)
    stub.disk.set(EMPTY, "{}")
    invalidateWorkspaceIndex()
    stub.emit("onDidChangeTabs", {
      opened: [{ input: new stub.TabInputCustom(uri, VIEW) }],
      closed: [],
      changed: [],
    })
    await flush()
    expect(executed).toEqual([])
    // An empty file: the file itself.
    expect(view.reveals[0].item).toEqual({ uri })
  })

  it("survives a reveal that fails, and skips a file it does not list", async () => {
    const { view } = await register()
    view.visible = true
    view.reveal = async () => {
      throw new Error("view disposed")
    }
    for (const path of [COLORS, "/ws/notes.json"])
      stub.emit("onDidChangeTabs", {
        opened: [{ input: new stub.TabInputCustom(stub.Uri.file(path), VIEW) }],
        closed: [],
        changed: [],
      })
    await flush()
    expect(view.reveals).toEqual([])
  })
})

describe("tokenAtlas.scopeToGroup", () => {
  const scope = (uri: stub.Uri, path: string[]) =>
    stub.commands.executeCommand("tokenAtlas.scopeToGroup", uri, path)

  it("opens the visual editor if needed, then scopes it", async () => {
    await register()
    const scopeTo = vi
      .spyOn(TokenEditorProvider, "scopeTo")
      .mockImplementation(() => {})
    const uri = stub.Uri.file(COLORS)
    await scope(uri, ["color"])
    expect(executed).toContain("vscode.openWith")
    expect(scopeTo).toHaveBeenCalledWith(uri, ["color"])

    executed.length = 0
    vi.spyOn(TokenEditorProvider, "isOpen").mockReturnValue(true)
    await scope(uri, [])
    expect(executed).toEqual([])
    expect(scopeTo).toHaveBeenLastCalledWith(uri, [])
  })

  it("leaves anything that is not a group alone", async () => {
    await register()
    const scopeTo = vi.spyOn(TokenEditorProvider, "scopeTo")
    await scope(stub.Uri.file(COLORS), ["color", "ink"])
    expect(scopeTo).not.toHaveBeenCalled()
    expect(executed).toEqual([])
  })
})

describe("tokenAtlas.revealToken", () => {
  const reveal = (path: string[]) =>
    stub.commands.executeCommand(
      "tokenAtlas.revealToken",
      stub.Uri.file(COLORS),
      path,
    )

  it("selects the token's key in the text editor", async () => {
    await register()
    const editor = {
      selection: undefined as unknown,
      revealRange: vi.fn(),
    }
    const show = vi
      .spyOn(stub.window, "showTextDocument")
      .mockResolvedValue(editor as never)
    await reveal(["color", "ink"])
    expect(show.mock.calls[0][1]).toEqual({ preserveFocus: false })
    const start = new stub.Position(0, COLORS_TEXT.indexOf('"ink"'))
    const end = new stub.Position(0, COLORS_TEXT.indexOf('"ink"') + 5)
    expect(editor.selection).toEqual(new stub.Selection(start, end))
    expect(editor.revealRange).toHaveBeenCalledWith(
      new stub.Range(start, end),
      stub.TextEditorRevealType.InCenterIfOutsideViewport,
    )
  })

  it("opens the file even when the token is gone from it", async () => {
    await register()
    const editor = { selection: undefined, revealRange: vi.fn() }
    vi.spyOn(stub.window, "showTextDocument").mockResolvedValue(editor as never)
    await reveal(["gone"])
    expect(editor.selection).toBeUndefined()
    expect(editor.revealRange).not.toHaveBeenCalled()
  })

  it("goes to the visual editor's detail panel when that is open", async () => {
    await register()
    vi.spyOn(TokenEditorProvider, "isOpen").mockReturnValue(true)
    const scopeTo = vi
      .spyOn(TokenEditorProvider, "scopeTo")
      .mockImplementation(() => {})
    await reveal(["color", "ink"])
    expect(scopeTo).toHaveBeenCalledWith(
      stub.Uri.file(COLORS),
      ["color"],
      ["color", "ink"],
    )
  })

  it("opens the visual editor first when that is the default", async () => {
    stub.settings.global.defaultEditor = "visual"
    await register()
    vi.spyOn(TokenEditorProvider, "isOpen")
      .mockReturnValueOnce(false)
      .mockReturnValueOnce(true)
    const scopeTo = vi
      .spyOn(TokenEditorProvider, "scopeTo")
      .mockImplementation(() => {})
    await reveal(["color", "ink"])
    expect(executed).toContain("vscode.openWith")
    expect(scopeTo).toHaveBeenCalledTimes(1)
  })
})
