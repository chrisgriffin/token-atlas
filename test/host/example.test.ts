/**
 * The first-run guide's practice file (`src/host/example.ts`, #174): copied
 * out of the package into the extension's own storage, opened as text or as
 * the table, and cut off from the workspace: a rename or a search that starts
 * in a file outside every workspace folder stays in it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { readFileSync } from "node:fs"

vi.mock("vscode", () => import("./vscode-stub"))

import { recordOpenWith } from "./open-with"
import * as stub from "./vscode-stub"
import { registerCodeUsageInvalidation } from "../../src/host/codeUsages"
import {
  mayDelete,
  registerDeprecation,
  setDeletePrompt,
  setRemovalPrompt,
} from "../../src/host/deprecate"
import { registerExample } from "../../src/host/example"
import { registerLanguageFeatures } from "../../src/host/languageFeatures"
import { applyRename } from "../../src/host/rename"
import { TokenEditorProvider } from "../../src/host/tokenEditorProvider"
import {
  findTokenFiles,
  invalidateWorkspaceIndex,
  registerIndexInvalidation,
} from "../../src/host/workspaceIndex"

const SHIPPED = "/ext/examples/02-tiered/tokens.json"
const COPY = "/storage/token-atlas/example.tokens.json"
const EXAMPLE = readFileSync("examples/02-tiered/tokens.json", "utf8")

let openWith: Array<unknown[]>
beforeEach(() => {
  stub.reset()
  stub.textEditorsShown.length = 0
  stub.disk.set(SHIPPED, EXAMPLE)
  openWith = recordOpenWith()
  const context = {
    subscriptions: [],
    extensionUri: stub.Uri.file("/ext"),
    globalStorageUri: stub.Uri.file("/storage/token-atlas"),
  } as never
  registerIndexInvalidation(context)
  registerCodeUsageInvalidation(context)
  registerExample(context)
  invalidateWorkspaceIndex()
})

afterEach(() => {
  TokenEditorProvider.forgetText(stub.Uri.file(COPY) as never)
  vi.restoreAllMocks()
})

const open = (view?: unknown) =>
  stub.commands.executeCommand("tokenAtlas.openExample", view)

describe("opening the example", () => {
  it("copies the shipped file into the extension's storage and nowhere else", async () => {
    await open()
    expect(stub.disk.get(COPY)).toBe(EXAMPLE)
    expect([...stub.disk.keys()].sort()).toEqual([SHIPPED, COPY].sort())
  })

  it("opens it as text, whatever the default editor, on the token to rename", async () => {
    stub.settings.global = { defaultEditor: "visual" }
    await open()
    const [{ uri, options }] = stub.textEditorsShown
    expect(uri.path).toBe(COPY)
    const { selection, preview } = options as {
      selection: stub.Range
      preview: boolean
    }
    expect(preview).toBe(false) // the next file opened must not replace it
    const at = (selection.start as stub.Position).character
    expect(EXAMPLE.slice(at).startsWith("action")).toBe(true)
    expect(selection.end).toEqual(selection.start)
    expect(TokenEditorProvider.prefersText(uri as never)).toBe(true)
    expect(openWith).toEqual([])
  })

  it("opens it as the table for the last step", async () => {
    await open("table")
    expect(stub.disk.get(COPY)).toBe(EXAMPLE)
    expect(openWith).toEqual([
      [stub.Uri.file(COPY), TokenEditorProvider.viewType],
    ])
    expect(stub.textEditorsShown).toEqual([])
  })

  it("opens where the example already is, never on top of the guide", async () => {
    const uri = stub.Uri.file(COPY)
    const text = { input: new stub.TabInputText(uri), isDirty: false }
    // The guide's page has no input. The example behind it does not count.
    const page = { input: undefined }
    const guide = { viewColumn: 1, activeTab: page, tabs: [page, text] }
    const table = {
      input: new stub.TabInputCustom(uri, TokenEditorProvider.viewType),
    }
    const side = { viewColumn: 2, activeTab: text as unknown, tabs: [text] }
    const groups = [guide, side]
    vi.spyOn(stub.window.tabGroups, "all", "get").mockReturnValue(
      groups as never,
    )
    await open("table")
    expect(openWith).toEqual([[uri, TokenEditorProvider.viewType, 2]])
    expect(stub.closedTabs).toEqual([text])
    Object.assign(side, { activeTab: table, tabs: [table] })
    await open()
    expect(stub.textEditorsShown[0].options).toMatchObject({ viewColumn: 2 })
  })

  it("keeps the changes made in it, and offers a fresh copy once the token is gone", async () => {
    const mine = EXAMPLE.replace('"action":', '"cta":')
    stub.disk.set(COPY, mine)
    await open()
    expect(stub.disk.get(COPY)).toBe(mine)
    const [doc] = stub.workspace.textDocuments
    expect(doc.getText()).toBe(mine)
    expect(stub.shown).toEqual([
      'This example no longer has the "action" token. Start over with a fresh copy?',
    ])
    expect(stub.textEditorsShown[0].options).toEqual({
      selection: undefined,
      preview: false,
      viewColumn: undefined,
    })
  })
})

describe("starting over", () => {
  beforeEach(() => {
    stub.disk.set(COPY, "{}")
    vi.spyOn(stub.window, "showInformationMessage").mockResolvedValue(
      "Start Over" as never,
    )
  })

  it("puts the example back as one edit, with the cursor on the token", async () => {
    await open()
    await vi.waitFor(() => expect(stub.textEditorsShown).toHaveLength(2))
    expect(stub.workspace.textDocuments[0].getText()).toBe(EXAMPLE)
    // The file on disk is the user's to save.
    expect(stub.disk.get(COPY)).toBe("{}")
    const { selection } = stub.textEditorsShown[1].options as {
      selection?: stub.Range
    }
    expect(selection).toBeDefined()
  })

  it("leaves the file as it is when the edit is turned down", async () => {
    stub.applyEditRefuses.value = true
    const apply = vi.spyOn(stub.workspace, "applyEdit")
    await open()
    await vi.waitFor(() => expect(apply).toHaveBeenCalled())
    await new Promise(r => setImmediate(r))
    expect(stub.textEditorsShown).toHaveLength(1)
  })
})

describe("the steps check themselves off", () => {
  const steps = () =>
    vi
      .mocked(stub.commands.executeCommand)
      .mock.calls.filter(([id]) => id === "setContext")
      .map(([, ...args]) => args)

  it("once a reference in the example is hovered", () => {
    const { provider } = stub.providers.find(p => p.kind === "hover")!
    const hover = (needle: string) =>
      (
        provider as { provideHover(doc: unknown, at: stub.Position): unknown }
      ).provideHover(
        stub.openDocument(COPY, EXAMPLE).doc,
        new stub.Position(0, EXAMPLE.indexOf(needle) + 3),
      )
    expect(hover('"$description"')).toBeUndefined()
    expect(steps()).toEqual([])
    expect(hover('"{primitive.color.blue-500}"')).toBeUndefined()
    expect(steps()).toEqual([["tokenAtlas.example.hovered", true]])
  })

  it("once the token is renamed in the example, and in no other file", () => {
    const renamed = EXAMPLE.replace("{semantic.color.action}", "{x}")
    stub.openDocument("/ws/other.json", EXAMPLE).edit(renamed)
    const example = stub.openDocument(COPY, EXAMPLE)
    example.edit(`${EXAMPLE}\n`)
    expect(steps()).toEqual([])
    example.edit(renamed)
    expect(steps()).toEqual([["tokenAtlas.example.renamed", true]])
  })
})

describe("a file outside the workspace", () => {
  const KEY = ["semantic", "color", "action"]
  const USER = '{"mine":{"$value":"{semantic.color.action}"}}'
  const CSS = ".a { color: var(--semantic-color-action); }"

  beforeEach(() => {
    stub.disk.set("/ws/mine.tokens.json", USER)
    stub.disk.set("/ws/mine.css", CSS)
  })

  it("is renamed without touching the workspace's references or code (#174)", async () => {
    const { doc } = stub.openDocument(COPY, EXAMPLE)
    const apply = vi.spyOn(stub.workspace, "applyEdit")
    await applyRename(doc as never, KEY, "cta", undefined, false)
    const { replacements } = apply.mock.calls[0][0]
    expect(new Set(replacements.map(r => r.uri.path))).toEqual(new Set([COPY]))
    expect(doc.getText()).toContain('"$value": "{semantic.color.cta}"')
    expect(doc.getText()).not.toContain("{semantic.color.action}")
  })

  it("stays out of the workspace when a workspace folder holds the storage (#174)", async () => {
    stub.workspace.workspaceFolders = [
      { uri: stub.Uri.file("/ws"), name: "ws", index: 0 },
      { uri: stub.Uri.file("/storage"), name: "home", index: 1 },
    ]
    stub.disk.set(COPY, EXAMPLE)
    invalidateWorkspaceIndex()
    registerLanguageFeatures({ subscriptions: [] } as never)
    const { doc } = stub.openDocument(COPY, EXAMPLE)
    expect(await references(doc)).toEqual([COPY])
    const mine = stub.openDocument("/ws/mine.tokens.json", USER).doc
    expect(await references(mine, '"{semantic')).not.toContain(COPY)
    const apply = vi.spyOn(stub.workspace, "applyEdit")
    await applyRename(doc as never, KEY, "cta", undefined, false)
    const { replacements } = apply.mock.calls[0][0]
    expect(new Set(replacements.map(r => r.uri.path))).toEqual(new Set([COPY]))
    expect(stub.disk.get("/ws/mine.tokens.json")).toBe(USER)
  })

  it("never rescans the workspace for a save to the example", async () => {
    stub.workspace.workspaceFolders = [
      { uri: stub.Uri.file("/storage"), name: "home", index: 0 },
    ]
    await findTokenFiles()
    const scans = stub.stats.findFiles
    stub.emit("watcher.change", stub.Uri.file(COPY))
    stub.emit("watcher.create", stub.Uri.file(COPY))
    await new Promise(r => setImmediate(r))
    await findTokenFiles()
    expect(stub.stats.findFiles).toBe(scans)
  })

  it("lists only its own references", async () => {
    registerLanguageFeatures({ subscriptions: [] } as never)
    const { doc } = stub.openDocument(COPY, EXAMPLE)
    const found = await references(doc)
    expect(found).toEqual([COPY])
  })

  it("reaches the workspace from a listed package installed above it", async () => {
    const installed = "/node_modules/@acme/tokens/tokens.json"
    stub.settings.global = { packages: ["@acme/tokens"] }
    stub.disk.set(installed, EXAMPLE)
    invalidateWorkspaceIndex()
    registerLanguageFeatures({ subscriptions: [] } as never)
    const { doc } = stub.openDocument(installed, EXAMPLE)
    expect(await references(doc)).toEqual([
      installed,
      "/ws/mine.tokens.json",
      "/ws/mine.css",
    ])
  })

  it("lists a resolver's own inline references", async () => {
    registerLanguageFeatures({ subscriptions: [] } as never)
    const { doc } = stub.openDocument(
      "/elsewhere/app.resolver.json",
      '{"version":"2025.10","resolutionOrder":[{"type":"set","name":"a","sources":[{"semantic":{"color":{"action":{"$type":"number","$value":1}}},"x":{"$value":"{semantic.color.action}"}}]}]}',
    )
    expect(await references(doc)).toEqual(["/elsewhere/app.resolver.json"])
  })

  it("counts only its own uses before a delete", async () => {
    stub.settings.global = { deprecationWorkflow: true }
    registerDeprecation({ subscriptions: [] } as never)
    const asked: string[] = []
    const restore = setDeletePrompt(async message => {
      asked.push(message)
      return undefined
    })
    const { doc } = stub.openDocument(COPY, EXAMPLE)
    expect(await mayDelete(doc as never, KEY)).toBe(false)
    restore()
    expect(asked).toEqual([
      '"semantic.color.action" still has 1 use. Deprecate it instead?',
    ])
  })

  it("counts only its own uses before a deprecated token goes", async () => {
    const asked: string[] = []
    const restore = setRemovalPrompt(async message => {
      asked.push(message)
      return true
    })
    stub.disk.set(
      "/ws/old.tokens.json",
      '{"semantic":{"color":{"action":{"$type":"number","$value":1,"$deprecated":true}}}}',
    )
    invalidateWorkspaceIndex()
    const { doc } = stub.openDocument(
      COPY,
      EXAMPLE.replace('"action": {', '"action": { "$deprecated": true,'),
    )
    expect(await mayDelete(doc as never, KEY)).toBe(true)
    restore()
    expect(asked).toEqual([
      '"semantic.color.action" is deprecated and still has 1 use. Remove it anyway?',
    ])
  })
})

/** The files Find References lists for `semantic.color.action` at `needle` in `doc`. */
async function references(
  doc: stub.StubDocument,
  needle = '"action"',
): Promise<string[]> {
  const { provider } = stub.providers.find(p => p.kind === "references")!
  const { provideReferences } = provider as {
    provideReferences(...args: unknown[]): Promise<Array<{ uri: stub.Uri }>>
  }
  const at = doc.getText().indexOf(needle) + 1
  const found = await provideReferences(
    doc,
    new stub.Position(0, at),
    {},
    { isCancellationRequested: false },
  )
  return found.map(l => l.uri.path)
}
