/**
 * The Token Editor provider against the stand-in `vscode` module: what each
 * webview intent writes to the document, what the host posts back, and the
 * modes a resolver gives a mode file. A panel is a local object whose
 * `postMessage` records, and whose dispose is fired by hand.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("vscode", () => import("./vscode-stub"))

import * as stub from "./vscode-stub"
import { parseTokens } from "../../src/core/parse"
import { indexTokens, resolveAliases } from "../../src/core/resolve"
import { validate } from "../../src/core/validate"
import { registerActiveSet } from "../../src/host/activeSet"
import { setDeletePrompt } from "../../src/host/deprecate"
import { TokenEditorProvider } from "../../src/host/tokenEditorProvider"
import {
  activeResolution,
  invalidateWorkspaceIndex,
  registerIndexInvalidation,
  setActiveSet,
} from "../../src/host/workspaceIndex"
import type * as vscode from "vscode"
import type { HostToWebview, WebviewToHost } from "../../src/shared/protocol"

const PATH = "/ws/colors.tokens.json"
/** A stub URI, typed as the `vscode` one the provider takes. */
const vsUri = (path: string) => stub.Uri.file(path) as unknown as vscode.Uri
const URI = vsUri(PATH)
const TOKENS = JSON.stringify(
  {
    color: {
      $type: "color",
      ink: { $value: "#000000" },
      paper: { $value: "#ffffff" },
      line: { $value: "{color.ink}" },
    },
    space: { $type: "number", one: { $value: 1 } },
  },
  null,
  2,
)

const state = new Map<string, unknown>()
const context = {
  extensionUri: stub.Uri.file("/ext"),
  globalState: {
    get: <T>(key: string, fallback: T) =>
      (state.has(key) ? state.get(key) : fallback) as T,
    update: async (key: string, value: unknown) => void state.set(key, value),
  },
  subscriptions: [],
}

/** Every panel opened, so each test can close what it opened. */
const panels: Array<{ dispose(): void }> = []

/** Opens the Token Editor on `path`; returns the panel and what it was posted. */
async function openEditor(path = PATH, text = TOKENS) {
  const existing = stub.workspace.textDocuments.find(d => d.uri.path === path)
  const doc = existing ?? stub.openDocument(path, text).doc
  const posted: HostToWebview[] = []
  const disposers: Array<() => void> = []
  let onMessage: ((msg: WebviewToHost) => Promise<void>) | undefined
  const reveals: unknown[][] = []
  const panel = {
    viewColumn: 1,
    webview: {
      options: {} as unknown,
      html: "",
      cspSource: "vscode-resource:",
      asWebviewUri: (uri: stub.Uri) => uri,
      postMessage: async (msg: HostToWebview) => posted.push(msg),
      onDidReceiveMessage: (l: (msg: WebviewToHost) => Promise<void>) => {
        onMessage = l
        return { dispose: () => {} }
      },
    },
    onDidDispose: (l: () => void) => {
      disposers.push(l)
      return { dispose: () => {} }
    },
    reveal: (...args: unknown[]) => reveals.push(args),
    dispose: () => {
      for (const l of disposers.splice(0)) l()
    },
  }
  panels.push(panel)
  await new TokenEditorProvider(context as never).resolveCustomTextEditor(
    doc as never,
    panel as never,
  )
  const send = (msg: WebviewToHost) => onMessage!(msg)
  return { doc, panel, posted, send, reveals }
}

const json = (doc: stub.StubDocument) => JSON.parse(doc.getText())

beforeEach(() => {
  stub.reset()
  state.clear()
  stub.disk.set(PATH, TOKENS)
  registerIndexInvalidation({ subscriptions: [] } as never)
  setActiveSet([])
  invalidateWorkspaceIndex()
})

afterEach(() => {
  for (const p of panels.splice(0)) p.dispose()
})

describe("opening", () => {
  it("registers under its view type, one editor per document", () => {
    TokenEditorProvider.register(context as never)
    expect(stub.customEditorProviders.at(-1)).toMatchObject({
      viewType: "tokenAtlas.tokenEditor.any",
      options: { supportsMultipleEditorsPerDocument: false },
    })
    expect(stub.customEditorProviders.at(-1)!.provider).toBeInstanceOf(
      TokenEditorProvider,
    )
  })

  it("shows a way back to text for a file with no tokens, and takes no intents", async () => {
    const { panel } = await openEditor("/ws/plain.json", '{ "a": 1 }')
    expect(panel.webview.options).toEqual({ enableCommandUris: true })
    expect(panel.webview.html).toContain(
      "This file has no design tokens, so the Token Editor has nothing to show.",
    )
    expect(panel.webview.html).toContain(
      'href="command:workbench.action.reopenTextEditor"',
    )
    expect(TokenEditorProvider.isOpen(vsUri("/ws/plain.json"))).toBe(false)
  })

  it("loads the webview script under a nonce for a token file", async () => {
    const { panel } = await openEditor()
    expect(panel.webview.options).toEqual({
      enableScripts: true,
      localResourceRoots: [context.extensionUri],
    })
    const nonce = /nonce="([A-Za-z0-9]{32})"/.exec(panel.webview.html)?.[1]
    expect(nonce).toBeDefined()
    expect(panel.webview.html).toContain(`script-src 'nonce-${nonce}'`)
    expect(panel.webview.html).toContain('src="file:///ext/dist/webview.js"')
    expect(TokenEditorProvider.isOpen(URI)).toBe(true)
  })

  it("posts the model on ready, with defaults for unset settings and stored column widths", async () => {
    state.set(TokenEditorProvider.columnWidthsKey, { name: 120 })
    const { send, posted } = await openEditor()
    await send({ type: "ready" })
    const init = posted.find(m => m.type === "init")
    expect(init).toMatchObject({
      type: "init",
      uri: URI.toString(),
      scope: [],
      selected: undefined,
      columnWidths: { name: 120 },
      modes: undefined,
      settings: {
        rootFontSize: 16,
        defaultColorSpace: "srgb",
        defaultDimensionUnit: "px",
        contrastTarget: "AA",
        modeView: "sideBySide",
      },
    })
  })

  it("posts the settings that are set", async () => {
    stub.settings.global = {
      rootFontSize: 10,
      defaultColorSpace: "oklch",
      defaultDimensionUnit: "rem",
      contrastTarget: "AAA",
      modeView: "single",
    }
    const { send, posted } = await openEditor()
    await send({ type: "ready" })
    expect(posted.find(m => m.type === "init")).toMatchObject({
      settings: {
        rootFontSize: 10,
        defaultColorSpace: "oklch",
        defaultDimensionUnit: "rem",
        contrastTarget: "AAA",
        modeView: "single",
      },
    })
  })

  it("posts srgb for a defaultColorSpace the format does not have (#263)", async () => {
    stub.settings.global = { defaultColorSpace: "p3" }
    const { send, posted } = await openEditor()
    await send({ type: "ready" })
    expect(posted.find(m => m.type === "init")).toMatchObject({
      settings: { defaultColorSpace: "srgb" },
    })
  })

  it("re-sends the model when a tokenAtlas setting changes, and not for another", async () => {
    const { posted } = await openEditor()
    stub.emit("onDidChangeConfiguration", {
      affectsConfiguration: (s: string) => s === "editor",
    })
    await new Promise(r => setTimeout(r, 20))
    expect(posted.filter(m => m.type === "update")).toHaveLength(0)
    stub.emit("onDidChangeConfiguration", {
      affectsConfiguration: (s: string) => s === "tokenAtlas",
    })
    await new Promise(r => setTimeout(r, 20))
    expect(posted.filter(m => m.type === "update")).toHaveLength(1)
  })

  it("posts the error when the model cannot be built", async () => {
    const { send, posted, doc } = await openEditor()
    // Scanned first, so only the model's own read of the text fails.
    await send({ type: "ready" })
    const read = vi.spyOn(doc, "getText").mockImplementation(() => {
      throw new Error("unreadable")
    })
    await send({ type: "ready" })
    read.mockRestore()
    expect(posted).toContainEqual({
      type: "error",
      message: "Error: unreadable",
    })
  })

  it("posts nothing to a panel closed while its model was being built", async () => {
    const { send, posted, panel } = await openEditor()
    const ready = send({ type: "ready" })
    panel.dispose()
    await ready
    expect(posted).toEqual([])
  })
})

describe("scope and notify", () => {
  it("scopes every editor on the file, revealing only the first, and selects once", async () => {
    const a = await openEditor()
    const b = await openEditor()
    TokenEditorProvider.scopeTo(URI, ["color"], ["color", "ink"])
    expect(TokenEditorProvider.scopeOf(URI)).toEqual(["color"])
    for (const { posted } of [a, b])
      expect(posted).toContainEqual({
        type: "scope",
        path: ["color"],
        select: ["color", "ink"],
      })
    expect(a.reveals).toEqual([[1, false]])
    expect(b.reveals).toEqual([])
    await a.send({ type: "ready" })
    await a.send({ type: "ready" })
    const inits = a.posted.filter(m => m.type === "init")
    expect(inits.map(m => "selected" in m && m.selected)).toEqual([
      ["color", "ink"],
      undefined,
    ])
    expect(inits.map(m => "scope" in m && m.scope)).toEqual([
      ["color"],
      ["color"],
    ])
  })

  it("keeps the scope the webview set, and drops it when the last editor closes", async () => {
    const a = await openEditor()
    const b = await openEditor()
    await a.send({ type: "setScope", path: ["space"] })
    expect(TokenEditorProvider.scopeOf(URI)).toEqual(["space"])
    a.panel.dispose()
    // The other editor still has its queue and its scope.
    expect(TokenEditorProvider.canReceive(URI)).toBe(true)
    expect(TokenEditorProvider.scopeOf(URI)).toEqual(["space"])
    b.panel.dispose()
    expect(TokenEditorProvider.canReceive(URI)).toBe(false)
    expect(TokenEditorProvider.scopeOf(URI)).toBeUndefined()
    expect(TokenEditorProvider.isOpen(URI)).toBe(false)
  })

  it("notifies every editor on the file, and nothing for a file none shows", async () => {
    const { posted } = await openEditor()
    TokenEditorProvider.notify(vsUri("/ws/other.json"), {
      type: "deleted",
      path: ["x"],
    })
    TokenEditorProvider.notify(URI, { type: "deleted", path: ["color"] })
    expect(posted).toEqual([{ type: "deleted", path: ["color"] }])
  })

  it("receive runs an intent on the newest editor, and fails with none open", async () => {
    await expect(async () =>
      TokenEditorProvider.receive(URI, { type: "ready" }),
    ).rejects.toThrow(`No Token Atlas editor is open on ${URI.toString()}`)
    const { posted } = await openEditor()
    await TokenEditorProvider.receive(URI, { type: "ready" })
    expect(posted.map(m => m.type)).toEqual(["init"])
  })

  it("remembers, then forgets, that a file is preferred as text", () => {
    TokenEditorProvider.preferText(URI)
    expect(TokenEditorProvider.prefersText(URI)).toBe(true)
    TokenEditorProvider.forgetText(URI)
    expect(TokenEditorProvider.prefersText(URI)).toBe(false)
  })
})

describe("edit intents", () => {
  it("setValue writes the $value", async () => {
    const { send, doc } = await openEditor()
    await send({ type: "setValue", path: ["color", "ink"], value: "#111111" })
    expect(json(doc).color.ink.$value).toBe("#111111")
  })

  it("setDescription writes a description, and an empty one removes it", async () => {
    const { send, doc } = await openEditor()
    await send({
      type: "setDescription",
      path: ["color", "ink"],
      description: "Body text",
    })
    expect(json(doc).color.ink.$description).toBe("Body text")
    await send({
      type: "setDescription",
      path: ["color", "ink"],
      description: "",
    })
    expect(json(doc).color.ink).not.toHaveProperty("$description")
  })

  it("setType writes the type, and a starter value with it when given", async () => {
    const { send, doc } = await openEditor()
    await send({
      type: "setType",
      path: ["space", "one"],
      tokenType: "dimension",
    })
    expect(json(doc).space.one).toEqual({ $value: 1, $type: "dimension" })
    await send({
      type: "setType",
      path: ["space", "one"],
      tokenType: "dimension",
      starterValue: { value: 4, unit: "px" },
    })
    expect(json(doc).space.one.$value).toEqual({ value: 4, unit: "px" })
  })

  it("setDeprecated writes a reason, true, a replacement, and false/undefined", async () => {
    const { send, doc } = await openEditor()
    await send({
      type: "setDeprecated",
      path: ["color", "ink"],
      deprecated: "Use paper",
    })
    expect(json(doc).color.ink.$deprecated).toBe("Use paper")
    await send({
      type: "setDeprecated",
      path: ["color", "paper"],
      deprecated: true,
      replacement: "color.ink",
    })
    expect(json(doc).color.paper.$deprecated).toBe("use {color.ink} instead")
    await send({
      type: "setDeprecated",
      path: ["color", "ink"],
      deprecated: false,
    })
    expect(json(doc).color.ink.$deprecated).toBe(false)
    await send({
      type: "setDeprecated",
      path: ["color", "ink"],
      deprecated: undefined,
    })
    expect(json(doc).color.ink).not.toHaveProperty("$deprecated")
  })

  it("tells the panel of a reason the file never kept (#207)", async () => {
    const { send, doc, posted } = await openEditor()
    const reason = (write: number) =>
      send({
        type: "setDeprecated",
        path: ["color", "ink"],
        deprecated: "Newer",
        write,
      })
    const updates = () =>
      posted
        .filter(m => m.type === "update")
        .map(m => [indexTokens(m.model).get("color.ink")?.deprecated, m.wrote])
    await send({ type: "ready" })
    // Undone before the one update that covers both edits.
    await reason(1)
    expect(json(doc).color.ink.$deprecated).toBe("Newer")
    const undo = new stub.WorkspaceEdit()
    undo.replace(
      doc.uri,
      new stub.Range(doc.positionAt(0), doc.positionAt(doc.getText().length)),
      TOKENS,
    )
    await stub.workspace.applyEdit(undo)
    await vi.waitFor(() => expect(updates()).toEqual([[undefined, 1]]))
    // Refused, as VS Code does an edit made on a stale version.
    stub.applyEditRefuses.value = true
    await reason(2)
    stub.emit("onDidChangeConfiguration", { affectsConfiguration: () => true })
    await vi.waitFor(() => expect(updates()).toContainEqual([undefined, 2]))
    // A page that loads again counts from the start.
    await send({ type: "ready" })
    expect(posted.at(-1)).toMatchObject({ type: "init", wrote: 0 })
  })

  describe("tells the panel of a reason it could not write (#216)", () => {
    const open = async () => {
      const editor = await openEditor()
      await editor.send({ type: "ready" })
      return {
        write: () =>
          editor.send({
            type: "setDeprecated",
            path: ["color", "ink"],
            deprecated: "Newer",
            write: 1,
          }),
        /** The reason and the write count of the first update. */
        update: () => {
          const m = editor.posted.find(m => m.type === "update")
          return (
            m && [indexTokens(m.model).get("color.ink")?.deprecated, m.wrote]
          )
        },
      }
    }

    it("with an update of its own when VS Code refuses the edit", async () => {
      const { write, update } = await open()
      stub.applyEditRefuses.value = true
      await write()
      expect(update()).toEqual([undefined, 1])
    })

    it("in the next update when the edit fails", async () => {
      const { write, update } = await open()
      vi.spyOn(stub.workspace, "applyEdit").mockRejectedValueOnce(
        new Error("failed"),
      )
      await write()
      stub.emit("onDidChangeConfiguration", {
        affectsConfiguration: () => true,
      })
      await vi.waitFor(() => expect(update()).toEqual([undefined, 1]))
    })
  })

  it("counts the values, descriptions and types it is done with, landed or not (#224, #231)", async () => {
    const { send, posted } = await openEditor()
    const path = ["color", "ink"]
    const counts = () =>
      posted.flatMap(m => ("edited" in m ? [[m.type, m.edited]] : []))
    const type = { path, tokenType: "number" } as const
    await send({ type: "ready" })
    await send({ type: "setValue", path, value: "#111111" })
    await send({ type: "setType", ...type })
    stub.applyEditRefuses.value = true
    await send({ type: "setDescription", path, description: "Body text" })
    await send({ type: "setType", path, tokenType: "color" })
    await send({ type: "setTypes", changes: [{ path, tokenType: "color" }] })
    await send({ type: "setDeprecated", path, deprecated: true, write: 1 })
    await send({ type: "ready" })
    expect(counts()).toEqual([
      ["init", 0],
      ["update", 3],
      ["update", 4],
      ["update", 5],
      ["update", 5],
      ["init", 0],
    ])
  })

  describe("an edit VS Code does not make (#223)", () => {
    const INK = { path: ["color", "ink"] }
    const setValue = { type: "setValue", ...INK, value: "#111111" } as const
    const setDescription = {
      type: "setDescription",
      ...INK,
      description: "Body text",
    } as const
    const setDeprecated = {
      type: "setDeprecated",
      ...INK,
      deprecated: true,
      write: 1,
    } as const
    const types = (posted: HostToWebview[]) => posted.map(m => m.type)
    afterEach(() => void vi.restoreAllMocks())

    it.each([setValue, setDescription])(
      "sends the panel an update when $type is refused",
      async msg => {
        const { send, posted, doc } = await openEditor()
        await send({ type: "ready" })
        stub.applyEditRefuses.value = true
        await send(msg)
        expect(types(posted)).toEqual(["init", "update"])
        expect(doc.getText()).toBe(TOKENS)
      },
    )

    it.each<WebviewToHost>([
      setValue,
      setDescription,
      setDeprecated,
      { type: "renameNode", ...INK, newName: "text" },
      { type: "deprecateNodes", paths: [INK.path] },
    ])("keeps the editor and says why when $type fails", async msg => {
      stub.settings.global.deprecationWorkflow = true
      stub.prompts.inputAnswer = ""
      stub.prompts.pickAnswer = { label: "No replacement", key: "" }
      const { send, posted } = await openEditor()
      await send({ type: "ready" })
      vi.spyOn(stub.workspace, "applyEdit").mockRejectedValueOnce(
        new Error("failed"),
      )
      await send(msg)
      expect(types(posted)).toEqual(["init", "update"])
      expect(stub.shown).toEqual(["Error: failed"])
    })

    describe("leaves an inherited token whole when its copy is refused", () => {
      const COPY = JSON.stringify({
        base: { x: { $value: 1, $extensions: { mode: { dark: 2 } } } },
        copy: { $extends: "{base}" },
      })
      const X = { path: ["copy", "x"] }
      it.each(
        [
          { ...setValue, ...X, value: 5 },
          { ...setDescription, ...X },
          { ...setDeprecated, ...X },
          { type: "setType", ...X, tokenType: "number" } as const,
          { type: "setModeValue", ...X, context: "dark", value: 3 } as const,
        ].flatMap(msg => [
          { type: msg.type, nth: 1, msg },
          { type: msg.type, nth: 2, msg },
        ]),
      )("$type, edit $nth", async ({ msg, nth }) => {
        const { send, doc } = await openEditor("/ws/copy.tokens.json", COPY)
        const apply = stub.workspace.applyEdit.bind(stub.workspace)
        let n = 0
        vi.spyOn(stub.workspace, "applyEdit").mockImplementation(
          async edit => ++n !== nth && apply(edit),
        )
        await send(msg)
        // Nothing, or the whole token: never one with no value or no modes.
        expect(json(doc).copy.x).toEqual(
          nth === 1 ? undefined : json(doc).base.x,
        )
      })
    })
  })

  it("addToken and addGroup add under the parent", async () => {
    const { send, doc } = await openEditor()
    await send({ type: "addToken", parentPath: ["color"], name: "accent" })
    await send({ type: "addGroup", parentPath: [], name: "radius" })
    expect(json(doc).color.accent).toEqual({ $value: 0 })
    expect(json(doc).radius).toEqual({})
  })

  it("a taken or invalid name says why and leaves the file", async () => {
    const { send, doc, posted } = await openEditor()
    await send({ type: "addToken", parentPath: ["color"], name: "ink" })
    await send({ type: "renameNode", path: ["color", "ink"], newName: "a.b" })
    expect(stub.shown).toEqual([
      '"color" already has a token or group named "ink".',
      '"a.b" is not a valid name: token names may not be empty, start with "$", or contain "{", "}", or ".".',
    ])
    expect(doc.getText()).toBe(TOKENS)
    expect(posted.filter(m => m.type === "error")).toEqual([])
  })

  it("deleteNode deletes and says so; a path no longer there posts nothing", async () => {
    const { send, doc, posted } = await openEditor()
    await send({ type: "deleteNode", path: ["space"] })
    expect(json(doc)).not.toHaveProperty("space")
    await send({ type: "deleteNode", path: ["gone"] })
    expect(posted.filter(m => m.type === "deleted")).toEqual([
      { type: "deleted", path: ["space"] },
    ])
  })

  it("deleteNode a used token's prompt cancels it, posting nothing", async () => {
    stub.settings.global.deprecationWorkflow = true
    const restore = setDeletePrompt(async () => undefined)
    try {
      const { send, doc, posted } = await openEditor()
      await send({ type: "deleteNode", path: ["color", "ink"] })
      expect(json(doc).color).toHaveProperty("ink")
      expect(posted.filter(m => m.type === "deleted")).toEqual([])
    } finally {
      restore()
    }
  })

  it("an intent VS Code does not carry out: a refused rename gets an update (#228)", async () => {
    const { send, posted } = await openEditor()
    await send({ type: "ready" })
    stub.applyEditRefuses.value = true
    await send({ type: "renameNode", path: ["color", "ink"], newName: "text" })
    expect(posted.map(m => m.type)).toEqual(["init", "update"])
  })

  it("renameNode renames and says so; a refused edit does not say so", async () => {
    const { send, doc, posted } = await openEditor()
    await send({ type: "renameNode", path: ["color", "paper"], newName: "bg" })
    expect(json(doc).color).toHaveProperty("bg")
    stub.applyEditRefuses.value = true
    await send({ type: "renameNode", path: ["color", "bg"], newName: "base" })
    expect(posted.filter(m => m.type === "renamed")).toEqual([
      { type: "renamed", path: ["color", "paper"], newName: "bg" },
    ])
  })

  it("moveNode swaps with the neighbor, and does nothing at an end or off the tree", async () => {
    const { send, doc } = await openEditor()
    const order = () => Object.keys(json(doc).color)
    await send({ type: "moveNode", path: ["color", "paper"], direction: "up" })
    expect(order()).toEqual(["$type", "paper", "ink", "line"])
    await send({
      type: "moveNode",
      path: ["color", "paper"],
      direction: "down",
    })
    expect(order()).toEqual(["$type", "ink", "paper", "line"])
    const before = doc.getText()
    await send({ type: "moveNode", path: ["color", "ink"], direction: "up" })
    await send({ type: "moveNode", path: ["color", "line"], direction: "down" })
    await send({ type: "moveNode", path: ["color", "gone"], direction: "up" })
    // Through a token, and through a group that does not exist.
    await send({
      type: "moveNode",
      path: ["color", "ink", "x"],
      direction: "up",
    })
    await send({ type: "moveNode", path: ["nope", "x"], direction: "up" })
    expect(doc.getText()).toBe(before)
  })

  it("moveNode moves a top-level group", async () => {
    const { send, doc } = await openEditor()
    await send({ type: "moveNode", path: ["space"], direction: "up" })
    expect(Object.keys(json(doc))).toEqual(["space", "color"])
  })

  it("reorderNodes writes the given order", async () => {
    const { send, doc } = await openEditor()
    await send({
      type: "reorderNodes",
      parentPath: ["color"],
      order: ["line", "paper", "ink"],
    })
    expect(Object.keys(json(doc).color)).toEqual([
      "$type",
      "line",
      "paper",
      "ink",
    ])
  })

  it("setColumnWidths stores the widths for every token file", async () => {
    const { send } = await openEditor()
    await send({ type: "setColumnWidths", widths: { value: 200 } })
    expect(state.get(TokenEditorProvider.columnWidthsKey)).toEqual({
      value: 200,
    })
  })

  it("an edit to an inherited token first writes the override into the extending group", async () => {
    const text = JSON.stringify(
      {
        light: { $type: "color", bg: { $value: "#ffffff" } },
        dark: { $extends: "{light}" },
      },
      null,
      2,
    )
    stub.disk.set("/ws/themes.tokens.json", text)
    const { send, doc } = await openEditor("/ws/themes.tokens.json", text)
    await send({
      type: "setDescription",
      path: ["dark", "bg"],
      description: "Inherited",
    })
    expect(json(doc).dark.bg).toEqual({
      $value: "#ffffff",
      $description: "Inherited",
    })
    expect(json(doc).light.bg).toEqual({ $value: "#ffffff" })
  })
})

describe("the type of a value typed over a reference (#277)", () => {
  const blue = { colorSpace: "srgb", components: [0, 0, 1], hex: "#0000ff" }
  const ink = { $type: "color", $value: blue }
  const FILE = "/ws/one.tokens.json"

  /** What the file has at `key`, and the problems it has, after `value` is
   *  typed there. */
  async function write(tokens: unknown, key: string, value: unknown) {
    const { doc, send } = await openEditor(
      FILE,
      JSON.stringify(tokens, null, 2),
    )
    await send({ type: "setValue", path: key.split("."), value })
    const model = parseTokens(doc.getText())
    resolveAliases(model)
    const at = key.split(".").reduce((o, name) => o[name], json(doc))
    return { at, issues: validate(model).issues, doc }
  }

  it.each([
    ["with no group's", { ink, bg: { $value: "{ink}" } }, "bg"],
    [
      "in a group that has another",
      { ink, g: { $type: "dimension", bg: { $value: "{ink}" } } },
      "g.bg",
    ],
    [
      "through a second reference",
      { ink, mid: { $value: "{ink}" }, bg: { $value: "{mid}" } },
      "bg",
    ],
  ])("is written with it: %s", async (_, tokens, key) => {
    const { at, issues } = await write(tokens, key, blue)
    expect(at).toEqual({ $type: "color", $value: blue })
    expect(issues).toEqual([])
  })

  it("is written over a reference to another file", async () => {
    const { at } = await write({ bg: { $value: "{color.ink}" } }, "bg", "#fff")
    expect(at).toEqual({ $type: "color", $value: "#fff" })
  })

  it("is written over a $ref", async () => {
    const { at, issues } = await write({ ink, bg: { $ref: "#/ink" } }, "bg", {
      ...blue,
    })
    expect(at).toMatchObject({ $type: "color", $value: blue })
    expect(issues).toEqual([])
  })

  it("is written over a reference a group has through $extends", async () => {
    const base = { bg: { $value: "{ink}" } }
    const tokens = { ink, base, copy: { $extends: "{base}" } }
    const { at, issues } = await write(tokens, "copy.bg", blue)
    expect(at).toEqual({ $type: "color", $value: blue })
    expect(issues).toEqual([])
  })

  it("is one edit with the value, each on its own line", async () => {
    const applyEdit = vi.spyOn(stub.workspace, "applyEdit")
    const { doc } = await write({ ink, bg: { $value: "{ink}" } }, "bg", "#fff")
    expect(applyEdit).toHaveBeenCalledTimes(1)
    expect(doc.getText()).toContain(`  "bg": {
    "$value": "#fff",
    "$type": "color"
  }`)
  })

  it.each([
    [
      "the file's group gives it",
      { ink, g: { $type: "color", bg: { $value: "{ink}" } } },
      "g.bg",
      blue,
      { $value: blue },
    ],
    [
      "the token has its own",
      { ink, bg: { $type: "color", $value: "{ink}" } },
      "bg",
      blue,
      { $type: "color", $value: blue },
    ],
    [
      "the value is a reference",
      { ink, bg: { $value: "{ink}" } },
      "bg",
      "{color.paper}",
      { $value: "{color.paper}" },
    ],
    ["the token had a value", { bg: { $value: 1 } }, "bg", 2, { $value: 2 }],
    [
      "the reference leads nowhere",
      { bg: { $value: "{gone}" } },
      "bg",
      2,
      { $value: 2 },
    ],
  ])("is left as it was when %s", async (_, tokens, key, value, now) => {
    expect((await write(tokens, key, value)).at).toEqual(now)
  })
})

describe("text and references", () => {
  it("openAsText prefers text for the file, opens it as text, and closes the editor", async () => {
    const opened: unknown[][] = []
    stub.commands.registerCommand("vscode.openWith", (...args) =>
      opened.push(args),
    )
    const { send } = await openEditor()
    await send({ type: "openAsText" })
    expect(TokenEditorProvider.prefersText(URI)).toBe(true)
    expect(opened).toEqual([[URI, "default"]])
    expect(TokenEditorProvider.isOpen(URI)).toBe(false)
  })

  it("openReference opens a token file in the editor scoped to the token", async () => {
    const otherPath = "/ws/other.tokens.json"
    const otherUri = stub.Uri.file(otherPath)
    const opened: unknown[][] = []
    stub.commands.registerCommand("vscode.openWith", (...args) =>
      opened.push(args),
    )
    const { send } = await openEditor()
    await send({
      type: "openReference",
      reference: {
        uri: otherUri.toString(),
        file: "other.tokens.json",
        line: 3,
        character: 4,
        path: ["a", "b"],
      },
    })
    expect(opened).toEqual([[otherUri, TokenEditorProvider.viewType]])
    expect(TokenEditorProvider.scopeOf(vsUri(otherPath))).toEqual(["a"])
  })

  it("openReference into a file already open in an editor only scopes it", async () => {
    const opened: unknown[][] = []
    stub.commands.registerCommand("vscode.openWith", (...args) =>
      opened.push(args),
    )
    const { send, posted } = await openEditor()
    await send({
      type: "openReference",
      reference: {
        uri: URI.toString(),
        file: "colors.tokens.json",
        line: 1,
        character: 0,
        path: ["color", "ink"],
      },
    })
    expect(opened).toEqual([])
    expect(posted).toContainEqual({
      type: "scope",
      path: ["color"],
      select: ["color", "ink"],
    })
  })

  it("openReference opens a use in code as text at the use", async () => {
    stub.disk.set("/ws/site.css", ".a { color: var(--color-ink); }")
    const { send } = await openEditor()
    await send({
      type: "openReference",
      reference: {
        uri: stub.Uri.file("/ws/site.css").toString(),
        file: "site.css",
        line: 1,
        character: 12,
      },
    })
    const shown = stub.textEditorsShown.at(-1)!
    expect(shown.uri.path).toBe("/ws/site.css")
    const at = new stub.Position(0, 12)
    expect(shown.options).toEqual({ selection: new stub.Range(at, at) })
  })

  it("openReference says why a file would not open, and keeps the editor", async () => {
    stub.commands.registerCommand("vscode.openWith", () => {
      throw "refused"
    })
    const { send, posted } = await openEditor()
    await send({
      type: "openReference",
      reference: {
        uri: stub.Uri.file("/ws/missing.css").toString(),
        file: "missing.css",
        line: 1,
        character: 0,
      },
    })
    await send({
      type: "openReference",
      reference: {
        uri: stub.Uri.file("/ws/x.tokens.json").toString(),
        file: "x.tokens.json",
        line: 1,
        character: 0,
        path: ["a"],
      },
    })
    expect(stub.shown).toEqual([
      "Could not open missing.css: ENOENT /ws/missing.css",
      "Could not open x.tokens.json: refused",
    ])
    expect(posted.filter(m => m.type === "error")).toEqual([])
  })
})

describe("modes", () => {
  const RESOLVER = "/ws/tokens.resolver.json"
  const resolver = (theme: Record<string, unknown>) =>
    JSON.stringify(
      {
        version: "2025.10",
        sets: {
          base: {
            sources: [
              { $ref: "base.tokens.json" },
              { color: { $type: "color", inline: { $value: "#0000ff" } } },
            ],
          },
        },
        modifiers: { theme },
        resolutionOrder: [
          { $ref: "#/sets/base" },
          { $ref: "#/modifiers/theme" },
        ],
      },
      null,
      2,
    )
  const mode = (bg: string) =>
    JSON.stringify({ color: { $type: "color", bg: { $value: bg } } }, null, 2)
  const THEME = {
    contexts: {
      light: [{ $ref: "light.tokens.json" }],
      dark: [{ $ref: "missing.tokens.json" }, { $ref: "dark.tokens.json" }],
      none: [],
    },
    default: "light",
  }

  /** The resolver and its files on disk; `light.tokens.json` open in the editor. */
  async function openLight(theme: Record<string, unknown> = THEME) {
    stub.disk.set(RESOLVER, resolver(theme))
    // Discovered first, and skipped: one that does not parse, one that lists no mode.
    stub.disk.set("/ws/a-broken.resolver.json", '{ "resolutionOrder": 5 }')
    stub.disk.set(
      "/ws/b-other.resolver.json",
      JSON.stringify({
        version: "2025.10",
        resolutionOrder: [
          { type: "set", name: "x", sources: [{ $ref: "base.tokens.json" }] },
        ],
      }),
    )
    stub.disk.set(
      "/ws/base.tokens.json",
      JSON.stringify({ base: { $type: "number", n: { $value: 1 } } }),
    )
    stub.disk.set("/ws/light.tokens.json", mode("#ffffff"))
    stub.disk.set("/ws/dark.tokens.json", mode("#000000"))
    invalidateWorkspaceIndex()
    return openEditor("/ws/light.tokens.json", mode("#ffffff"))
  }

  const modesOf = async (
    send: (m: WebviewToHost) => Promise<void>,
    posted: HostToWebview[],
  ) => {
    await send({ type: "ready" })
    const init = posted.filter(m => m.type === "init").at(-1)
    return init && "modes" in init ? init.modes : undefined
  }

  it("gives a mode file its modifier's contexts and each one's values", async () => {
    const { send, posted } = await openLight()
    const modes = await modesOf(send, posted)
    expect(modes).toEqual({
      modifier: "theme",
      contexts: ["light", "dark", "none"],
      own: "light",
      active: "light",
      values: {
        light: {
          "color.bg": {
            value: "#ffffff",
            resolved: "#ffffff",
            type: "color",
            file: "light.tokens.json",
            held: true,
          },
        },
        dark: {
          "color.bg": {
            value: "#000000",
            resolved: "#000000",
            type: "color",
            file: "dark.tokens.json",
            held: true,
          },
        },
        none: {
          "color.bg": {
            value: undefined,
            resolved: undefined,
            file: undefined,
          },
        },
      },
    })
  })

  it("shows a mode the value its reference has in an installed package", async () => {
    stub.workspace.workspaceFolders = [
      { uri: stub.Uri.file("/ws"), name: "ws", index: 0 },
    ]
    stub.settings.global.packages = ["acme"]
    stub.disk.set(
      "/ws/node_modules/acme/tokens.json",
      JSON.stringify({ acme: { ink: { $type: "color", $value: "#101010" } } }),
    )
    const { send, posted } = await openLight()
    stub.disk.set("/ws/dark.tokens.json", mode("{acme.ink}"))
    invalidateWorkspaceIndex()
    expect((await modesOf(send, posted))?.values.dark).toEqual({
      "color.bg": {
        value: "{acme.ink}",
        resolved: "#101010",
        type: "color",
        file: "dark.tokens.json",
        held: true,
      },
    })
    stub.workspace.workspaceFolders = []
  })

  it.each([
    ["listed in tokenAtlas.packages", ["acme"]],
    ["not listed", []],
  ])(
    "never writes a mode's value into an installed package's file, %s (#272)",
    async (_, packages) => {
      stub.workspace.workspaceFolders = [
        { uri: stub.Uri.file("/ws"), name: "ws", index: 0 },
      ]
      stub.settings.global.packages = packages
      const DARK = "/ws/node_modules/acme/dark.tokens.json"
      stub.disk.set(DARK, mode("#101010"))
      const { send, posted } = await openLight({
        contexts: {
          light: [{ $ref: "light.tokens.json" }],
          dark: [
            { $ref: "dark.tokens.json" },
            { $ref: "./node_modules/acme/dark.tokens.json" },
          ],
          mine: [
            { $ref: "./node_modules/acme/dark.tokens.json" },
            { $ref: "dark.tokens.json" },
          ],
        },
        default: "light",
      })
      const path = ["color", "bg"]
      const set = { type: "setModeValue" as const, path, value: "#222222" }
      await send({ ...set, context: "dark" })
      const texts = () =>
        stub.workspace.textDocuments
          .filter(d => d.uri.path === DARK)
          .map(d => d.getText())
      expect(texts().filter(t => t !== mode("#101010"))).toEqual([])

      const values = (await modesOf(send, posted))!.values
      expect(values.dark["color.bg"].file).toBeUndefined()
      expect(values.mine["color.bg"].file).toBe("dark.tokens.json")
      stub.workspace.workspaceFolders = []
    },
  )

  it("never writes a mode's value into an installed package's file, from one of its own (#272)", async () => {
    stub.settings.global.exclude = [] // else no resolver there is read
    const HOME = "/ws/node_modules/acme"
    stub.disk.set(`${HOME}/theme.resolver.json`, resolver(THEME))
    stub.disk.set(`${HOME}/dark.tokens.json`, mode("#101010"))
    stub.disk.set(`${HOME}/light.tokens.json`, mode("#ffffff"))
    invalidateWorkspaceIndex()
    const { send, posted } = await openEditor(
      `${HOME}/light.tokens.json`,
      mode("#ffffff"),
    )
    const values = (await modesOf(send, posted))!.values
    expect(values.dark["color.bg"].file).toBeUndefined()
    // The open file's own, which tells it among the files a mode follows.
    expect(values.light["color.bg"].file).toBe("light.tokens.json")
  })

  it("marks the active resolution's context, its default, or its own when the input names none", async () => {
    const resolverUri = stub.Uri.file(RESOLVER).toString()
    const { send, posted } = await openLight()
    setActiveSet([], true, { resolver: resolverUri, input: { theme: "dark" } })
    expect((await modesOf(send, posted))?.active).toBe("dark")
    setActiveSet([], true, { resolver: resolverUri })
    expect((await modesOf(send, posted))?.active).toBe("light")
    setActiveSet([], true, { resolver: resolverUri, input: { theme: "gone" } })
    expect((await modesOf(send, posted))?.active).toBe("light")
  })

  it("falls back to its own context when the active resolution names none and there is no default", async () => {
    const { send, posted } = await openLight({ contexts: THEME.contexts })
    setActiveSet([], true, { resolver: stub.Uri.file(RESOLVER).toString() })
    expect((await modesOf(send, posted))?.active).toBe("light")
  })

  it("setMode picks the context and leaves the resolver's other modifiers be", async () => {
    const picked: unknown[] = []
    stub.commands.registerCommand("tokenAtlas.chooseActiveSet", arg =>
      picked.push(arg),
    )
    const { send } = await openLight()
    await send({ type: "setMode", context: "dark" })
    expect(picked).toEqual([
      {
        resolver: stub.Uri.file(RESOLVER).toString(),
        input: { theme: "dark" },
        keepOthers: true,
      },
    ])
  })

  it("setMode and setModeValue do nothing in a file that is no mode", async () => {
    const picked: unknown[] = []
    stub.commands.registerCommand("tokenAtlas.chooseActiveSet", arg =>
      picked.push(arg),
    )
    const { send, doc } = await openEditor()
    await send({ type: "setMode", context: "dark" })
    await send({
      type: "setModeValue",
      context: "dark",
      path: ["color", "ink"],
      value: "#123456",
    })
    expect(picked).toEqual([])
    expect(doc.getText()).toBe(TOKENS)
  })

  it("setModeValue writes the value into the context's own file", async () => {
    const { send } = await openLight()
    await send({
      type: "setModeValue",
      context: "dark",
      path: ["color", "bg"],
      value: "#111111",
    })
    const dark = stub.workspace.textDocuments.find(
      d => d.uri.path === "/ws/dark.tokens.json",
    )!
    expect(json(dark).color.bg.$value).toBe("#111111")
    // A context with no file of its own, or a token it lacks: nowhere to write.
    const before = dark.getText()
    await send({
      type: "setModeValue",
      context: "none",
      path: ["color", "bg"],
      value: "#222222",
    })
    await send({
      type: "setModeValue",
      context: "dark",
      path: ["color", "nope"],
      value: "#222222",
    })
    await send({
      type: "setModeValue",
      context: "nope",
      path: ["color", "bg"],
      value: "#222222",
    })
    expect(dark.getText()).toBe(before)
  })

  describe("the type of a mode's first value for a token (#258)", () => {
    const DARK = "/ws/dark.tokens.json"
    const blue = { colorSpace: "srgb", components: [0, 0, 1], hex: "#0000ff" }
    const typed = { color: { $type: "color", bg: { $value: blue } } }

    /** What the dark file has, and the problems it has, after `value` goes in
     *  its column for \`color.bg\`. */
    async function writeDark(light: unknown, dark: unknown, value: unknown) {
      stub.disk.set(RESOLVER, resolver(THEME))
      stub.disk.set("/ws/light.tokens.json", JSON.stringify(light))
      stub.disk.set(DARK, JSON.stringify(dark, null, 2))
      invalidateWorkspaceIndex()
      const { send } = await openEditor(
        "/ws/light.tokens.json",
        JSON.stringify(light),
      )
      const path = ["color", "bg"]
      await send({ type: "setModeValue", context: "dark", path, value })
      const doc = stub.workspace.textDocuments.find(d => d.uri.path === DARK)!
      const model = parseTokens(doc.getText())
      resolveAliases(model)
      return { bg: json(doc).color.bg, issues: validate(model).issues, doc }
    }

    it.each([
      ["its group's, in a file with no such group", typed, {}],
      [
        "its own, in a file whose group has none",
        { color: { bg: { $type: "color", $value: blue } } },
        { color: { ink: { $type: "color", $value: blue } } },
      ],
      [
        "its own, in a file whose group has another",
        typed,
        { color: { $type: "dimension" } },
      ],
      [
        "the one its reference has",
        {
          ink: { $type: "color", $value: blue },
          color: { bg: { $value: "{ink}" } },
        },
        {},
      ],
      [
        "its group's, in place of a reference",
        typed,
        { color: { bg: { $value: "{color.ink}" } } },
      ],
    ])("is written with it: %s", async (_, light, dark) => {
      const { bg, issues } = await writeDark(light, dark, blue)
      expect(bg).toEqual({ $type: "color", $value: blue })
      expect(issues).toEqual([])
    })

    it("is left as it is in a file that does not parse", async () => {
      const broken = '{ "color": { "bg": { "$value": 1 } } "space": {} }'
      stub.disk.set(RESOLVER, resolver(THEME))
      stub.disk.set("/ws/light.tokens.json", JSON.stringify(typed))
      stub.disk.set(DARK, broken)
      invalidateWorkspaceIndex()
      const { send } = await openEditor(
        "/ws/light.tokens.json",
        JSON.stringify(typed),
      )
      const path = ["color", "bg"]
      await send({ type: "setModeValue", context: "dark", path, value: 2 })
      const dark = stub.workspace.textDocuments.find(d => d.uri.path === DARK)!
      expect(dark.getText()).toBe(broken.replace("1", "2"))
    })

    it("goes before the value, each on its own line", async () => {
      const { doc } = await writeDark(typed, {}, "#0000ff")
      expect(doc.getText()).toBe(`{
  "color": {
    "bg": {
      "$type": "color",
      "$value": "#0000ff"
    }
  }
}`)
    })

    it.each([
      ["the file's group gives it", typed, { color: { $type: "color" } }, blue],
      ["the value is a reference", typed, {}, "{color.ink}"],
      ["the token has none", { color: { bg: { $value: 1 } } }, {}, 2],
      [
        "the file has a value of its own",
        typed,
        { color: { bg: { $value: 1 } } },
        blue,
      ],
    ])("is left out when %s", async (_, light, dark, value) => {
      const { bg } = await writeDark(light, dark, value)
      expect(bg).toEqual({ $value: value })
    })

    it("stays the file's own, once it has one", async () => {
      const bg = { $type: "dimension", $value: "{space}" }
      const dark = await writeDark(typed, { color: { bg } }, blue)
      expect(dark.bg).toEqual({ $type: "dimension", $value: blue })
    })
  })

  describe("the type another mode gives a first value (#278)", () => {
    const blue = { colorSpace: "srgb", components: [0, 0, 1], hex: "#0000ff" }
    const bare = { g: { bg: { $value: blue } } }
    const typed = (type: string) => ({
      g: { bg: { $type: type, $value: blue } },
    })
    const grouped = (type: string) => ({
      g: { $type: type, ink: { $value: blue } },
    })
    /** A file whose group has its type from the one it extends. */
    const extending = {
      base: { $type: "color", ink: { $value: blue } },
      g: { $extends: "{base}" },
    }
    /** Each mode's files, the high-contrast ones built on another mode. */
    const LAYERS = {
      light: ["light"],
      lightHC: ["light", "lightHC"],
      dark: ["dark"],
      darkHC: ["dark", "darkHC"],
    }

    /** What lightHC's file has for `g.bg` after a value goes in its column,
     *  and whether it is a color there, with darkHC's file open. */
    async function writeLightHC(files: Record<string, unknown>) {
      const contexts = Object.fromEntries(
        Object.entries(LAYERS).map(([mode, layers]) => [
          mode,
          layers.map(name => ({ $ref: `${name}.tokens.json` })),
        ]),
      )
      stub.disk.set(RESOLVER, resolver({ contexts, default: "light" }))
      for (const name of Object.keys(LAYERS))
        stub.disk.set(
          `/ws/${name}.tokens.json`,
          JSON.stringify(files[name] ?? {}),
        )
      invalidateWorkspaceIndex()
      const { send } = await openEditor(
        "/ws/darkHC.tokens.json",
        JSON.stringify(files.darkHC),
      )
      const path = ["g", "bg"]
      await send({
        type: "setModeValue",
        context: "lightHC",
        path,
        value: blue,
      })
      const doc = stub.workspace.textDocuments.find(
        d => d.uri.path === "/ws/lightHC.tokens.json",
      )!
      const tokens = resolveAliases(parseTokens(doc.getText()))
      return { bg: json(doc).g.bg, type: tokens.get("g.bg")!.resolvedType }
    }

    it.each([
      [
        "the one it has in that mode, before another's",
        { light: typed("color"), dark: typed("dimension"), darkHC: bare },
      ],
      [
        "the one it has in that mode, before its file's group's",
        { light: typed("color"), lightHC: grouped("number"), darkHC: bare },
      ],
      [
        "another mode's, when that mode gives none",
        { dark: typed("color"), darkHC: bare },
      ],
      [
        "the open file's, before any mode's",
        { light: typed("dimension"), darkHC: typed("color") },
      ],
    ])("is written with it: %s", async (_, files) => {
      const { bg } = await writeLightHC(files)
      expect(bg).toEqual({ $type: "color", $value: blue })
    })

    it.each([
      [
        "its file's group gives one",
        { lightHC: grouped("color"), dark: typed("dimension"), darkHC: bare },
        "color",
      ],
      [
        "its file's group extends one that gives it",
        { lightHC: extending, dark: typed("dimension"), darkHC: bare },
        "color",
      ],
      ["no mode gives one", { light: bare, darkHC: bare }, undefined],
    ])("is left out when %s", async (_, files, type) => {
      const written = await writeLightHC(files)
      expect(written).toEqual({ bg: { $value: blue }, type })
    })
  })

  describe("inside tokens (#155)", () => {
    const INLINE = `{
  "white": { "$value": "#ffffff" },
  "bg": {
    "$value": "{white}",
    "$extensions": { "mode": { "dark": { "$value": "#000000" } } }
  },
  "line": { "$value": "{bg}" },
  "base": {
    "x": { "$value": 1, "$extensions": { "mode": { "dark": 2 }, "tool": 9 } }
  },
  "copy": { "$extends": "{base}" }
}
`
    const openInline = () => openEditor("/ws/inline.tokens.json", INLINE)

    it("gives the file its own modes, after Value", async () => {
      const { send, posted } = await openInline()
      expect(await modesOf(send, posted)).toMatchObject({
        inline: true,
        modifier: "mode",
        contexts: ["$value", "dark"],
        own: "$value",
        active: "$value",
        values: {
          dark: {
            bg: { value: "#000000", resolved: "#000000", fallback: false },
            line: { value: "{bg}", resolved: "#000000", fallback: true },
          },
        },
      })
    })

    it("setModeValue changes that mode's value and nothing else", async () => {
      const { send, doc } = await openInline()
      const set = (context: string, path: string[], value: unknown) =>
        send({ type: "setModeValue", context, path, value })
      await set("dark", ["bg"], "#111111")
      expect(doc.getText()).toBe(INLINE.replace("#000000", "#111111"))
      await set("dark", ["line"], "{white}")
      expect(doc.getText()).toBe(
        INLINE.replace("#000000", "#111111").replace(
          '"{bg}" }',
          '"{bg}", "$extensions": { "mode": { "dark": "{white}" } } }',
        ),
      )
      const before = doc.getText()
      await set("gone", ["line"], "{white}")
      expect(doc.getText()).toBe(before)
    })

    it("an inherited token's first edit keeps the modes it had", async () => {
      const { send, doc } = await openInline()
      await send({ type: "setValue", path: ["copy", "x"], value: 5 })
      expect(json(doc).copy.x).toEqual({
        $value: 5,
        $extensions: { mode: { dark: 2 } },
      })
    })

    it("setModeValue edits a mode only a token inherited from another file writes", async () => {
      stub.disk.set(
        "/ws/base.tokens.json",
        JSON.stringify({
          base: { x: { $value: 1, $extensions: { mode: { dark: 2 } } } },
        }),
      )
      invalidateWorkspaceIndex()
      const { send, posted, doc } = await openEditor(
        "/ws/copy.tokens.json",
        '{ "copy": { "$extends": "{base}" } }',
      )
      expect((await modesOf(send, posted))?.contexts).toEqual([
        "$value",
        "dark",
      ])
      await send({
        type: "setModeValue",
        context: "dark",
        path: ["copy", "x"],
        value: 3,
      })
      expect(json(doc).copy.x).toEqual({
        $value: 1,
        $extensions: { mode: { dark: 3 } },
      })
    })
  })

  describe("setModeValue counts among the edits done with (#245)", () => {
    const set = { type: "setModeValue" as const, path: ["color", "bg"] }
    const last = (posted: HostToWebview[]) => posted.at(-1)!

    it("once it is written", async () => {
      const { send, posted } = await openLight()
      await send({ type: "ready" })
      await send({ ...set, context: "dark", value: "#111111" })
      invalidateWorkspaceIndex()
      await vi.waitFor(() =>
        expect(last(posted)).toMatchObject({ type: "update", edited: 1 }),
      )
    })

    it.each([
      ["is refused", "dark", true],
      ["has nowhere to write", "none", false],
    ])("and gets an update when it %s", async (_, context, refuses) => {
      const { send, posted } = await openLight()
      await send({ type: "ready" })
      stub.applyEditRefuses.value = refuses
      await send({ ...set, context, value: "#111111" })
      expect(posted.map(m => m.type)).toEqual(["init", "update"])
      expect(last(posted)).toMatchObject({ edited: 1 })
    })
  })

  it("a mode's file that will not open: setModeValue says why and keeps the editor (#264)", async () => {
    const { send, posted } = await openLight()
    await send({ type: "ready" })
    stub.disk.delete("/ws/dark.tokens.json")
    await send({
      type: "setModeValue",
      context: "dark",
      path: ["color", "bg"],
      value: "#111111",
    })
    expect(posted.map(m => m.type)).toEqual(["init", "update"])
    expect(posted.at(-1)).toMatchObject({ edited: 1 })
    expect(stub.shown).toEqual(["Error: ENOENT /ws/dark.tokens.json"])
  })

  it("a mode's file that cannot take the value: setModeValue says why and keeps the editor (#264)", async () => {
    const { send, posted } = await openLight()
    // `color` is a group in the light file.
    stub.disk.set("/ws/dark.tokens.json", '{ "color": "#000000" }')
    invalidateWorkspaceIndex()
    await send({ type: "ready" })
    await send({
      type: "setModeValue",
      context: "dark",
      path: ["color", "bg"],
      value: "#111111",
    })
    expect(posted.map(m => m.type)).not.toContain("error")
    expect(posted.at(-1)).toMatchObject({ type: "update", edited: 1 })
    expect(stub.shown).toEqual([
      "Error: Can not add index to parent of type string",
    ])
  })

  describe("an intent VS Code does not carry out (#228)", () => {
    const failing = async () => {
      throw new Error("Unable to write into user settings.")
    }
    afterEach(() => void vi.restoreAllMocks())

    it.each<[string, WebviewToHost, () => void]>([
      [
        "setMode",
        { type: "setMode", context: "dark" },
        () =>
          stub.commands.registerCommand("tokenAtlas.chooseActiveSet", failing),
      ],
      [
        "setModeView",
        { type: "setModeView", view: "single" },
        () => {
          const { getConfiguration } = stub.workspace
          vi.spyOn(stub.workspace, "getConfiguration").mockImplementation(
            (...args) =>
              Object.assign(getConfiguration(...args), {
                inspect: () => undefined,
                update: failing,
              }),
          )
        },
      ],
      [
        "setColumnWidths (#264)",
        { type: "setColumnWidths", widths: {} },
        () => {
          vi.spyOn(context.globalState, "update").mockImplementation(failing)
        },
      ],
      [
        "openAsText (#264)",
        { type: "openAsText" },
        () => stub.commands.registerCommand("vscode.openWith", failing),
      ],
    ])("%s says why and keeps the editor", async (_, msg, fail) => {
      fail()
      const { send, posted } = await openLight()
      await send({ type: "ready" })
      await send(msg)
      expect(posted.map(m => m.type)).toEqual(["init", "update"])
      expect(posted.at(-1)).toMatchObject({
        modes: { active: "light" },
        settings: { modeView: "sideBySide" },
      })
      expect(stub.shown).toEqual(["Error: Unable to write into user settings."])
    })
  })

  it("a choice made before another change landed: two editors switch two modifiers (#247)", async () => {
    const subscriptions: Array<{ dispose(): void }> = []
    let release = () => {}
    const saving = new Promise<void>(r => (release = r))
    registerActiveSet({
      subscriptions,
      workspaceState: { get: () => undefined, update: () => saving },
    } as never)
    try {
      const contexts = (...names: string[]) => ({
        contexts: Object.fromEntries(
          names.map(n => [n, [{ $ref: `${n}.tokens.json` }]]),
        ),
        default: names[0],
      })
      stub.disk.set(
        RESOLVER,
        JSON.stringify({
          version: "2025.10",
          modifiers: {
            theme: contexts("light", "dark"),
            size: contexts("sm", "lg"),
          },
          resolutionOrder: [
            { $ref: "#/modifiers/theme" },
            { $ref: "#/modifiers/size" },
          ],
        }),
      )
      for (const n of ["light", "dark", "sm", "lg"])
        stub.disk.set(`/ws/${n}.tokens.json`, mode("#ffffff"))
      invalidateWorkspaceIndex()
      const theme = await openEditor("/ws/light.tokens.json", mode("#ffffff"))
      const size = await openEditor("/ws/sm.tokens.json", mode("#ffffff"))
      const both = [
        theme.send({ type: "setMode", context: "dark" }),
        size.send({ type: "setMode", context: "lg" }),
      ]
      // Both are asked for before the first is saved.
      await new Promise(r => setTimeout(r, 20))
      release()
      await Promise.all(both)
      expect(activeResolution()?.input).toEqual({ theme: "dark", size: "lg" })
      expect(stub.shown).toEqual([])
    } finally {
      for (const s of subscriptions) s.dispose()
    }
  })

  it("a choice made as a file is renamed: setMode follows a resolver renamed during the scan it waits for (#253)", async () => {
    const subscriptions: Array<{ dispose(): void }> = []
    registerActiveSet({
      subscriptions,
      workspaceState: { get: () => undefined, update: async () => {} },
    } as never)
    const NEW = "/ws/new.resolver.json"
    try {
      const { send } = await openLight()
      await send({ type: "ready" })
      const findFiles = stub.workspace.findFiles.bind(stub.workspace)
      vi.spyOn(stub.workspace, "findFiles").mockImplementationOnce(
        async (...args) => {
          const listed = await findFiles(...args)
          stub.disk.set(NEW, stub.disk.get(RESOLVER)!)
          stub.disk.delete(RESOLVER)
          stub.emit("onDidRenameFiles", {
            files: [
              { oldUri: stub.Uri.file(RESOLVER), newUri: stub.Uri.file(NEW) },
            ],
          })
          return listed
        },
      )
      invalidateWorkspaceIndex()
      await send({ type: "setMode", context: "dark" })
      expect(stub.shown).toEqual([])
      expect(activeResolution()).toEqual({
        resolver: stub.Uri.file(NEW).toString(),
        input: { theme: "dark" },
      })
    } finally {
      vi.restoreAllMocks()
      for (const s of subscriptions) s.dispose()
    }
  })

  it("setMode shows the mode it had after a choice that could not be saved (#239)", async () => {
    const subscriptions: Array<{ dispose(): void }> = []
    registerActiveSet({
      subscriptions,
      workspaceState: {
        get: () => undefined,
        update: async () => {
          throw new Error("Unable to save.")
        },
      },
    } as never)
    try {
      const { send, posted } = await openLight()
      await send({ type: "ready" })
      await send({ type: "setMode", context: "dark" })
      expect(posted.at(-1)).toMatchObject({
        type: "update",
        modes: { active: "light" },
      })
      expect(stub.shown).toEqual(["Error: Unable to save."])
    } finally {
      for (const s of subscriptions) s.dispose()
    }
  })

  it("setModeView writes where a workspace value already is, else the user's", async () => {
    const updates: unknown[][] = []
    let workspaceValue: string | undefined
    vi.spyOn(stub.workspace, "getConfiguration").mockImplementation(
      () =>
        ({
          get: () => undefined,
          inspect: () => ({ workspaceValue }),
          update: async (...args: unknown[]) => void updates.push(args),
        }) as never,
    )
    try {
      const { send } = await openEditor()
      await send({ type: "setModeView", view: "sideBySide" })
      workspaceValue = "single"
      await send({ type: "setModeView", view: "single" })
    } finally {
      vi.restoreAllMocks()
    }
    expect(updates).toEqual([
      ["modeView", "sideBySide", stub.ConfigurationTarget.Global],
      ["modeView", "single", stub.ConfigurationTarget.Workspace],
    ])
  })
})
