/**
 * Rename across the workspace (`rename.ts`) against the stand-in `vscode`
 * module: F2's provider, `Rename Without Alias`, and the `applyRename` the
 * visual editor calls, with the old name kept as a deprecated alias when the
 * deprecation workflow is on. What is pinned is the edit each builds — which
 * files it touches and what it writes — and what each tells the user.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("vscode", () => import("./vscode-stub"))

import * as stub from "./vscode-stub"
import { inlineSources } from "../../src/core"
import { registerCodeUsageInvalidation } from "../../src/host/codeUsages"
import {
  applyRename,
  registerRename,
  setAliasNotice,
} from "../../src/host/rename"
import { TokenEditorProvider } from "../../src/host/tokenEditorProvider"
import {
  invalidateWorkspaceIndex,
  registerIndexInvalidation,
} from "../../src/host/workspaceIndex"

const PATH = "/ws/colors.tokens.json"
const OTHER = "/ws/brand.tokens.json"
const GONE = "/ws/gone.tokens.json"
const RESOLVER = "/ws/app.resolver.json"
const LOST_RESOLVER = "/ws/lost.resolver.json"
const SCSS = "/ws/app.scss"
const GENERATED = "/ws/gen.scss"
const LOST_CODE = "/ws/lost.scss"
const STALE_CODE = "/ws/stale.scss"

const json = (v: unknown) => JSON.stringify(v, null, 2)

const TOKENS = json({
  color: {
    $type: "color",
    ink: { $value: "#000000" },
    old: { $value: "#111111" },
    empty: {},
  },
  meta: { note: 1 },
})
const OTHER_TOKENS = json({
  brand: {
    $type: "color",
    text: { $value: "{color.ink}" },
    legacy: { $value: "#222222", $deprecated: "Use {color.ink}." },
  },
})
const RESOLVER_TEXT = json({
  version: "2025.10",
  resolutionOrder: [
    {
      type: "set",
      name: "a",
      sources: [{ local: { $type: "color", x: { $value: "{color.ink}" } } }],
    },
    {
      type: "set",
      name: "b",
      sources: [{ more: { $type: "color", y: { $value: "{local.x}" } } }],
    },
    { type: "set", name: "c", sources: [{}] },
  ],
})

/** A code file whose `getText(range)` reads the range, as VS Code's does (one line). */
function codeDoc(path: string, text: string) {
  return {
    uri: stub.Uri.file(path),
    languageId: "scss",
    version: 1,
    isClosed: false,
    getText: (range?: stub.Range) =>
      range
        ? text.slice(
            (range.start as stub.Position).character,
            (range.end as stub.Position).character,
          )
        : text,
    positionAt: (offset: number) => new stub.Position(0, offset),
    offsetAt: (p: stub.Position) => p.character,
  }
}

type RenameProvider = {
  prepareRename(
    doc: unknown,
    position: unknown,
  ): { range: stub.Range; placeholder: string } | undefined
  provideRenameEdits(
    doc: unknown,
    position: unknown,
    newName: string,
  ): Promise<stub.WorkspaceEdit | undefined>
}
const provider = () => stub.renameProviders[0] as RenameProvider
const at = (doc: stub.StubDocument, needle: string, nth = 0) => {
  let i = -1
  for (let n = 0; n <= nth; n++) i = doc.getText().indexOf(needle, i + 1)
  return new stub.Position(0, i + 1)
}
const tick = () => new Promise(r => setTimeout(r, 5))
const edited = (edit: stub.WorkspaceEdit) =>
  edit.replacements.map(r => [r.uri.path, r.content])

let notify: ReturnType<typeof vi.spyOn>
let restoreNotice: (() => void) | undefined

beforeEach(() => {
  stub.reset()
  for (const [p, t] of [
    [PATH, TOKENS],
    [OTHER, OTHER_TOKENS],
    [GONE, json({ g: { $type: "number", $value: 1 } })],
    [RESOLVER, RESOLVER_TEXT],
    [LOST_RESOLVER, json({ version: "2025.10", resolutionOrder: [] })],
    [SCSS, ".a { color: $color-ink; outline-color: $color-ink; }"],
    [GENERATED, "// Do not edit\n.b { color: $color-ink; }"],
    [LOST_CODE, ".c { color: $color-ink; }"],
    [STALE_CODE, ".d { color: $color-ink; }"],
  ])
    stub.disk.set(p, t)
  const context = { subscriptions: [] } as never
  registerIndexInvalidation(context)
  registerCodeUsageInvalidation(context)
  registerRename(context)
  stub.emit("onDidChangeWorkspaceFolders")
  invalidateWorkspaceIndex()
  notify = vi.spyOn(TokenEditorProvider, "notify")
  // Code files open as VS Code would hand them over; one is gone, one changed on disk.
  const open = stub.workspace.openTextDocument
  vi.spyOn(stub.workspace, "openTextDocument").mockImplementation(
    async (uri: stub.Uri) => {
      if (uri.path === LOST_CODE) throw new Error("ENOENT")
      if (uri.path === STALE_CODE)
        return codeDoc(uri.path, ".d { color: #00000000000; }") as never
      if (uri.path.endsWith(".scss"))
        return codeDoc(uri.path, stub.disk.get(uri.path)!) as never
      return open(uri)
    },
  )
})

afterEach(() => {
  restoreNotice?.()
  restoreNotice = undefined
  vi.restoreAllMocks()
})

/** Scan the workspace, then lose the two files that are only on disk. */
async function scanThenLose() {
  await provider().provideRenameEdits(
    stub.openDocument("/ws/probe.json", "{}").doc,
    new stub.Position(0, 0),
    "x",
  )
  const { findResolverFiles, findTokenFiles } =
    await import("../../src/host/workspaceIndex")
  await findTokenFiles()
  await findResolverFiles()
  stub.disk.delete(GONE)
  stub.disk.delete(LOST_RESOLVER)
}

describe("F2", () => {
  it("renames the key and every use across token files, inline sources and code", async () => {
    await scanThenLose()
    const { doc } = stub.openDocument(PATH, TOKENS)
    const edit = await provider().provideRenameEdits(
      doc,
      at(doc, '"ink"'),
      "black",
    )
    expect(edited(edit!)).toEqual([
      [PATH, '"black"'],
      [OTHER, '"{color.black}"'],
      [RESOLVER, '"{color.black}"'],
      [SCSS, "black"],
      [SCSS, "black"],
    ])
  })

  it("keeps the old name as an alias, and moves a replacement that named it", async () => {
    stub.settings.global.deprecationWorkflow = true
    const { doc } = stub.openDocument(PATH, TOKENS)
    const edit = await provider().provideRenameEdits(
      doc,
      at(doc, '"ink"'),
      "black",
    )
    const contents = edit!.replacements.map(r => r.content)
    expect(contents).toContain('"Use {color.black}."')
    expect(contents.some(c => c.includes('"$deprecated"'))).toBe(true)
  })

  it("renames a key in a resolver's inline source, there and in its sibling source", async () => {
    const { doc } = stub.openDocument(RESOLVER, RESOLVER_TEXT)
    const edit = await provider().provideRenameEdits(doc, at(doc, '"x"'), "z")
    expect(edited(edit!)).toEqual([
      [RESOLVER, '"z"'],
      [RESOLVER, '"{local.z}"'],
    ])
  })

  it("tells the open editor once the edit lands, and waits for nothing on the same name", async () => {
    stub.disk.delete(SCSS)
    stub.disk.delete(RESOLVER)
    const { doc } = stub.openDocument(PATH, TOKENS)
    stub.openDocument(OTHER, OTHER_TOKENS)
    const same = await provider().provideRenameEdits(
      doc,
      at(doc, '"ink"'),
      "ink",
    )
    await stub.workspace.applyEdit(same!)
    expect(notify).not.toHaveBeenCalled()
    await stub.workspace.applyEdit(
      (await provider().provideRenameEdits(doc, at(doc, '"ink"'), "black"))!,
    )
    expect(notify).toHaveBeenCalledWith(doc.uri, {
      type: "renamed",
      path: ["color", "ink"],
      newName: "black",
    })
  })

  it("prepares a rename on a key with its name as the placeholder", () => {
    const { doc } = stub.openDocument(RESOLVER, RESOLVER_TEXT)
    const prepared = provider().prepareRename(doc, at(doc, '"x"'))
    expect(prepared!.placeholder).toBe("x")
    const start = doc.getText().indexOf('"x"')
    expect(prepared!.range).toEqual(
      new stub.Range(
        new stub.Position(0, start),
        new stub.Position(0, start + 3),
      ),
    )
  })

  it("refuses to prepare anywhere but a token or group name", () => {
    const { doc } = stub.openDocument(PATH, TOKENS)
    const message = "Put the cursor on a token or group name to rename it."
    expect(() => provider().prepareRename(doc, at(doc, '"$value"'))).toThrow(
      message,
    )
    expect(() => provider().prepareRename(doc, at(doc, '"#000000"'))).toThrow(
      message,
    )
    expect(() => provider().prepareRename(doc, at(doc, '"meta"'))).toThrow(
      message,
    )
  })

  it("does nothing in a JSON file that holds no tokens", async () => {
    const { doc } = stub.openDocument("/ws/plain.json", '{ "a": 1 }')
    expect(provider().prepareRename(doc, at(doc, '"a"'))).toBeUndefined()
    expect(
      await provider().provideRenameEdits(doc, at(doc, '"a"'), "b"),
    ).toBeUndefined()
  })

  it("offers nothing outside a resolver's inline sources, or past an empty one", async () => {
    const { doc } = stub.openDocument(RESOLVER, RESOLVER_TEXT)
    expect(
      await provider().provideRenameEdits(doc, at(doc, '"version"'), "v"),
    ).toBeUndefined()
    const empty = inlineSources(RESOLVER_TEXT).find(s => s.text === "{}")!
    expect(
      await provider().provideRenameEdits(
        doc,
        new stub.Position(0, empty.offset + 2),
        "v",
      ),
    ).toBeUndefined()
  })

  it("offers nothing on a key a duplicate hides from the tree", async () => {
    const text =
      '{"a":{"x":{"$value":1,"$type":"number"}},"a":{"y":{"$value":2,"$type":"number"}}}'
    const { doc } = stub.openDocument("/ws/dup.tokens.json", text)
    expect(
      await provider().provideRenameEdits(doc, at(doc, '"y"'), "z"),
    ).toBeUndefined()
  })
})

describe("the alias notice after F2", () => {
  it("offers removal once the edit lands, and removes the alias on the click", async () => {
    stub.settings.global.deprecationWorkflow = true
    const notices: string[] = []
    restoreNotice = setAliasNotice(async message => {
      notices.push(message)
      return "Remove alias"
    })
    const { doc, edit } = stub.openDocument(PATH, TOKENS)
    const other = stub.openDocument(OTHER, OTHER_TOKENS)
    const rename = await provider().provideRenameEdits(
      doc,
      at(doc, '"ink"'),
      "black",
    )
    other.edit(OTHER_TOKENS.replace("#222222", "#333333")) // another document
    edit(TOKENS.replace("#111111", "#121212")) // no alias yet
    expect(notices).toEqual([])
    await stub.workspace.applyEdit(rename!)
    await tick()
    expect(notices).toEqual([
      'Renamed "color.ink" to "color.black". "color.ink" stays as a deprecated alias, so its uses outside this workspace keep working.',
    ])
    const color = JSON.parse(doc.getText()).color
    expect(color).toHaveProperty("black")
    expect(color).not.toHaveProperty("ink")
  })

  it("stops waiting when the document is emptied", async () => {
    stub.settings.global.deprecationWorkflow = true
    const notices: string[] = []
    restoreNotice = setAliasNotice(async message => {
      notices.push(message)
      return undefined
    })
    const { doc, edit } = stub.openDocument(PATH, TOKENS)
    await provider().provideRenameEdits(doc, at(doc, '"ink"'), "black")
    edit("")
    await tick()
    expect(notices).toEqual([])
  })

  it("says the alias stays when its source left the resolver while the notice was up", async () => {
    stub.settings.global.deprecationWorkflow = true
    const { doc, edit } = stub.openDocument(RESOLVER, RESOLVER_TEXT)
    const rename = await provider().provideRenameEdits(doc, at(doc, '"x"'), "z")
    restoreNotice = setAliasNotice(async () => {
      edit(json({ version: "2025.10", resolutionOrder: [] }))
      return "Remove alias"
    })
    // Before it lands the source is gone once: nothing to wait for yet.
    const before = doc.getText()
    edit(json({ version: "2025.10", resolutionOrder: [] }))
    edit(before)
    await stub.workspace.applyEdit(rename!)
    await tick()
    expect(stub.shown).toContain(
      '"local.x" is no longer the alias the rename left, so it stays.',
    )
  })
})

/** Leave only files the stand-in can apply an edit to: token files open, no code. */
function openTokenFilesOnly() {
  for (const p of [SCSS, GENERATED, LOST_CODE, STALE_CODE]) stub.disk.delete(p)
  stub.disk.delete(GONE)
  stub.disk.delete(LOST_RESOLVER)
  stub.openDocument(OTHER, OTHER_TOKENS)
  resolver = stub.openDocument(RESOLVER, RESOLVER_TEXT).doc
}
let resolver: stub.StubDocument

describe("applyRename", () => {
  beforeEach(openTokenFilesOnly)
  it("keeps the alias and leaves it when VS Code's notice is dismissed", async () => {
    const { doc } = stub.openDocument(PATH, TOKENS)
    expect(
      await applyRename(
        doc as never,
        ["color", "ink"],
        "black",
        undefined,
        true,
      ),
    ).toBe(true)
    await tick()
    expect(stub.shown).toEqual([
      'Renamed "color.ink" to "color.black". "color.ink" stays as a deprecated alias, so its uses outside this workspace keep working.',
    ])
    expect(JSON.parse(doc.getText()).color).toHaveProperty("ink")
  })

  it("says the alias stays when it changed before the click", async () => {
    const { doc, edit } = stub.openDocument(PATH, TOKENS)
    restoreNotice = setAliasNotice(async () => {
      edit(TOKENS)
      return "Remove alias"
    })
    await applyRename(doc as never, ["color", "ink"], "black", undefined, true)
    await tick()
    expect(stub.shown).toContain(
      '"color.ink" is no longer the alias the rename left, so it stays.',
    )
    expect(doc.getText()).toBe(TOKENS)
  })

  it("removes the alias from a resolver's inline source it was kept in", async () => {
    const doc = resolver
    restoreNotice = setAliasNotice(async () => "Remove alias")
    const scope = inlineSources(RESOLVER_TEXT)[0]
    await applyRename(doc as never, ["local", "x"], "z", scope, true)
    await tick()
    const local = JSON.parse(doc.getText()).resolutionOrder[0].sources[0].local
    expect(local).toHaveProperty("z")
    expect(local).not.toHaveProperty("x")
  })

  it("renames an empty group with no alias to offer and no code to touch", async () => {
    const notices: string[] = []
    restoreNotice = setAliasNotice(async message => {
      notices.push(message)
      return undefined
    })
    const { doc } = stub.openDocument(PATH, TOKENS)
    expect(
      await applyRename(
        doc as never,
        ["color", "empty"],
        "void",
        undefined,
        true,
      ),
    ).toBe(true)
    await tick()
    expect(JSON.parse(doc.getText()).color).toHaveProperty("void")
    expect(notices).toEqual([])
  })
})

describe("Rename Without Alias", () => {
  const run = (...args: unknown[]) =>
    stub.commands.executeCommand("tokenAtlas.renameWithoutAlias", ...args)
  const editor = (doc: stub.StubDocument, position: stub.Position) =>
    Object.assign(stub.window, {
      activeTextEditor: { document: doc, selection: { active: position } },
    })

  beforeEach(() => {
    stub.settings.global.deprecationWorkflow = true
    openTokenFilesOnly()
  })
  afterEach(() => {
    Object.assign(stub.window, { activeTextEditor: undefined })
  })

  it("says rename keeps no old name while the workflow is off", async () => {
    stub.settings.global.deprecationWorkflow = false
    expect(await run()).toBe(false)
    expect(stub.shown).toEqual([
      "The deprecation workflow is off, so rename already keeps no old name.",
    ])
  })

  it("renames the visual editor's row, asking for the name, and tells the editor", async () => {
    const { doc } = stub.openDocument(PATH, TOKENS)
    stub.prompts.inputAnswer = "black"
    expect(await run({ uri: doc.uri.toString(), path: ["color", "ink"] })).toBe(
      true,
    )
    expect(stub.prompts.inputBoxes).toEqual([
      { title: "Rename color.ink without an alias", value: "ink" },
    ])
    expect(JSON.parse(doc.getText()).color).not.toHaveProperty("ink")
    expect(notify).toHaveBeenCalledWith(doc.uri, {
      type: "renamed",
      path: ["color", "ink"],
      newName: "black",
    })
  })

  it("renames a group in a resolver's inline source given by its arguments", async () => {
    const doc = resolver
    expect(await run(doc.uri, ["local"], "own")).toBe(true)
    expect(
      JSON.parse(doc.getText()).resolutionOrder[0].sources[0],
    ).toHaveProperty("own.x")
    expect(notify).toHaveBeenCalledWith(doc.uri, {
      type: "renamed",
      path: ["resolutionOrder", "0", "sources", "0", "local"],
      newName: "own",
    })
  })

  it("does nothing for a path in no source", async () => {
    const { doc } = stub.openDocument(PATH, TOKENS)
    expect(await run(doc.uri, ["nowhere"], "x")).toBe(false)
  })

  it("asks for the cursor without an editor, off a token file, or off a name", async () => {
    const message = "Put the cursor on a token or group name to rename it."
    expect(await run()).toBe(false)
    const plain = stub.openDocument("/ws/plain.json", '{ "a": 1 }').doc
    editor(plain, at(plain, '"a"'))
    expect(await run()).toBe(false)
    const { doc } = stub.openDocument(PATH, TOKENS)
    editor(doc, at(doc, '"#000000"'))
    expect(await run()).toBe(false)
    expect(stub.shown).toEqual([message, message, message])
  })

  it("renames the name under the cursor", async () => {
    const { doc } = stub.openDocument(PATH, TOKENS)
    editor(doc, at(doc, '"old"'))
    expect(await run(undefined, undefined, "older")).toBe(true)
    expect(JSON.parse(doc.getText()).color).toHaveProperty("older")
  })

  it("stops when the name prompt is cancelled", async () => {
    const { doc } = stub.openDocument(PATH, TOKENS)
    expect(await run(doc.uri, ["color", "ink"])).toBe(false)
    expect(doc.getText()).toBe(TOKENS)
  })

  it("tells the editor nothing when VS Code refuses the edit", async () => {
    const { doc } = stub.openDocument(PATH, TOKENS)
    stub.applyEditRefuses.value = true
    expect(await run(doc.uri, ["color", "ink"], "black")).toBe(false)
    expect(notify).not.toHaveBeenCalled()
  })

  it("shows a taken or invalid name as an error", async () => {
    const { doc } = stub.openDocument(PATH, TOKENS)
    expect(await run(doc.uri, ["color", "ink"], "old")).toBe(false)
    expect(await run(doc.uri, ["color", "ink"], "a.b")).toBe(false)
    expect(stub.shown).toEqual([
      '"color" already has a token or group named "old".',
      '"a.b" is not a valid name: token names may not be empty, start with "$", or contain "{", "}", or ".".',
    ])
  })

  it("lets any other failure through", async () => {
    const { doc } = stub.openDocument(PATH, TOKENS)
    vi.spyOn(stub.workspace, "applyEdit").mockRejectedValue(new Error("boom"))
    await expect(run(doc.uri, ["color", "ink"], "black")).rejects.toThrow(
      "boom",
    )
  })
})
