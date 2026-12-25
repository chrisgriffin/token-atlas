/**
 * `tokenAtlas.packages` (#161): where a listed package is found, what its
 * tokens do in the index, what they are kept out of, and what refuses to edit
 * them.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("vscode", () => import("./vscode-stub"))

import * as stub from "./vscode-stub"
import { packageEntry } from "../../src/core"
import { registerCodeUsageInvalidation } from "../../src/host/codeUsages"
import { registerExportFeatures } from "../../src/host/exportFeatures"
import { packageFiles } from "../../src/host/packages"
import { applyRename, registerRename } from "../../src/host/rename"
import {
  buildWorkspaceIndex,
  findTokenFiles,
  registerIndexInvalidation,
  setActiveSet,
} from "../../src/host/workspaceIndex"

const json = (v: unknown) => JSON.stringify(v)
const color = (hex: string) => ({ $type: "color", $value: hex })
const HOME = "/repo/app/node_modules/@acme/tokens"
const TOKENS = `${HOME}/dist/tokens.json`

let context: { subscriptions: Array<{ dispose(): unknown }> }
beforeEach(() => {
  stub.reset()
  stub.workspace.workspaceFolders = [
    { uri: stub.Uri.file("/repo/app"), name: "app", index: 0 },
  ]
  for (const [path, text] of Object.entries({
    "/repo/app/src/own.json": json({
      link: { $type: "color", $value: "{acme.brand}" },
    }),
    [`${HOME}/package.json`]: json({ name: "@acme/tokens", $type: "x" }),
    [`${HOME}/readme.md`]: '"$value"',
    [`${HOME}/dist/meta.json`]: json({ built: true }),
    [TOKENS]: json({
      acme: { brand: color("#0055ff"), ink: { $value: "{acme.brand}" } },
    }),
    [`${HOME}/node_modules/dep/tokens.json`]: json({ dep: color("#111111") }),
  }))
    stub.disk.set(path, text)
  context = { subscriptions: [] }
  setActiveSet([])
  registerIndexInvalidation(context as never)
  registerCodeUsageInvalidation(context as never)
  stub.emit("onDidChangeWorkspaceFolders")
})
afterEach(() => {
  for (const s of context.subscriptions) s.dispose()
  setActiveSet([])
  stub.workspace.workspaceFolders = []
  vi.restoreAllMocks()
})

const list = (...packages: string[]) => {
  stub.settings.global.packages = packages
  stub.emit("onDidChangeConfiguration", {
    affectsConfiguration: (s: string) => s === "tokenAtlas.packages",
  })
}
const files = async () => (await packageFiles()).map(u => u.path)
const hit = async (key: string) => (await buildWorkspaceIndex()).get(key)
const WARNING = (entry: string) =>
  `Token Atlas did not find "${entry}" from tokenAtlas.packages in node_modules, so its tokens are missing.`

describe("finding a package", () => {
  it("reads nothing until one is listed", async () => {
    expect(await files()).toEqual([])
    expect(await hit("acme.brand")).toBeUndefined()
  })

  it("reads its JSON and .tokens files, never its manifest or its own packages", async () => {
    stub.disk.set(`${HOME}/a.tokens`, json({ a: color("#222222") }))
    list("@acme/tokens")
    expect(await files()).toEqual([
      `${HOME}/a.tokens`,
      `${HOME}/dist/meta.json`,
      TOKENS,
    ])
    expect((await hit("acme.brand"))!.uri.path).toBe(TOKENS)
    expect(await hit("dep")).toBeUndefined()
  })

  it("reads one folder or one file when the entry goes on to name it", async () => {
    stub.disk.set(`${HOME}/ios/tokens.json`, json({ ios: color("#333333") }))
    list("@acme/tokens/dist")
    expect(await files()).toEqual([`${HOME}/dist/meta.json`, TOKENS])
    list("@acme/tokens/ios/tokens.json")
    expect(await files()).toEqual([`${HOME}/ios/tokens.json`])
  })

  it.each([
    ["acme", { name: "acme", inside: "" }],
    ["@acme/tokens/", { name: "@acme/tokens", inside: "" }],
    ["../secrets", undefined],
    ["@../secrets", undefined],
    ["acme/../../secrets", undefined],
    ["@acme", undefined],
    ["", undefined],
  ])("reads the entry %j as %j", (entry, expected) => {
    expect(packageEntry(entry)).toEqual(expected)
  })

  it("looks above the workspace folder, then beside each package.json in it", async () => {
    stub.disk.set("/repo/node_modules/up/t.json", json({ up: color("#1") }))
    stub.disk.set("/repo/app/ui/package.json", "{}")
    stub.disk.set("/repo/app/docs/package.json", "{}")
    stub.disk.set("/repo/app/site/package.json", "{}")
    for (const at of ["ui", "site"])
      stub.disk.set(
        `/repo/app/${at}/node_modules/near/t.json`,
        json({ near: color("#2") }),
      )
    list("up", "near")
    expect(await files()).toEqual([
      "/repo/node_modules/up/t.json",
      "/repo/app/site/node_modules/near/t.json",
    ])
  })

  it("names one that is not there in one warning, until the list changes", async () => {
    list("@acme/gone", "@acme/tokens/nope", "../up", "@acme/tokens")
    await files()
    await files()
    expect(stub.shown).toEqual([
      WARNING("@acme/gone"),
      WARNING("@acme/tokens/nope"),
      WARNING("../up"),
    ])
    list("@acme/gone")
    await files()
    expect(stub.shown).toHaveLength(4)
  })

  it("reads one linked into place, and follows no link inside it", async () => {
    const { Directory, File } = stub.FileType
    const link = 64 // FileType.SymbolicLink, added to what it points at
    const { stat, readDirectory } = stub.workspace.fs
    vi.spyOn(stub.workspace.fs, "stat").mockImplementation(async uri => {
      const found = await stat(uri)
      return uri.path === HOME
        ? { ...found, type: (Directory | link) as stub.FileType }
        : found
    })
    vi.spyOn(stub.workspace.fs, "readDirectory").mockImplementation(
      async uri => [
        ...(await readDirectory(uri)),
        ["loop", (Directory | link) as stub.FileType],
        ["loop.json", (File | link) as stub.FileType],
      ],
    )
    list("@acme/tokens")
    expect(await files()).toEqual([`${HOME}/dist/meta.json`, TOKENS])
  })

  it("counts one it cannot read as not there, until an install ends", async () => {
    const read = vi
      .spyOn(stub.workspace.fs, "readDirectory")
      .mockRejectedValue(new Error("EACCES"))
    list("@acme/tokens")
    expect(await hit("link")).toBeDefined()
    expect(await hit("acme.brand")).toBeUndefined()
    expect(stub.shown).toEqual([WARNING("@acme/tokens")])
    read.mockRestore()
    stub.emit("watcher.create", stub.Uri.file(`${HOME}/../../.yarn-integrity`))
    expect(await hit("acme.brand")).toBeDefined()
  })

  it("looks above the workspace folder when the search for others fails", async () => {
    vi.spyOn(stub.workspace, "findFiles").mockRejectedValue(new Error("no"))
    list("@acme/tokens")
    expect(await files()).toEqual([`${HOME}/dist/meta.json`, TOKENS])
  })

  it("reads none in a window with no folder open", async () => {
    list("@acme/tokens")
    stub.workspace.workspaceFolders = undefined
    expect(await files()).toEqual([])
    stub.emit("onDidChangeWorkspaceFolders")
  })
})

describe("its tokens in the index", () => {
  it("resolve references written in the workspace", async () => {
    list("@acme/tokens")
    expect((await hit("link"))!.token.resolvedValue).toBe("#0055ff")
  })

  it("lose a path to the workspace, and keep their own references", async () => {
    list("@acme/tokens")
    stub.disk.set(
      "/repo/app/src/z.json",
      json({ acme: { brand: color("#ff0000") } }),
    )
    stub.emit("onDidChangeWorkspaceFolders")
    expect((await hit("link"))!.token.resolvedValue).toBe("#ff0000")
    expect((await hit("acme.ink"))!.token.resolvedValue).toBe("#0055ff")
  })

  it("stay whichever set is active, a resolver's included", async () => {
    list("@acme/tokens")
    stub.disk.set("/repo/app/src/other.json", json({ other: color("#3") }))
    stub.disk.set(
      "/repo/app/src/theme.json",
      json({ acme: { brand: color("#00ff00") } }),
    )
    stub.emit("onDidChangeWorkspaceFolders")
    await buildWorkspaceIndex()
    const at = (file: string) =>
      stub.Uri.file(`/repo/app/src/${file}`).toString()
    setActiveSet([at("other.json")])
    expect((await hit("acme.brand"))!.uri.path).toBe(TOKENS)
    expect(await hit("link")).toBeUndefined()
    setActiveSet([at("theme.json"), at("own.json")], true)
    expect((await hit("link"))!.token.resolvedValue).toBe("#00ff00")
    expect((await hit("acme.ink"))!.token.resolvedValue).toBe("#0055ff")
  })

  it("are no file of the workspace's own", async () => {
    list("@acme/tokens")
    await buildWorkspaceIndex()
    expect((await findTokenFiles()).map(f => f.uri.path)).toEqual([
      "/repo/app/src/own.json",
    ])
  })

  it("skip a file that cannot be read", async () => {
    list("@acme/tokens")
    const read = stub.workspace.fs.readFile
    vi.spyOn(stub.workspace.fs, "readFile").mockImplementation(async uri => {
      if (uri.path === TOKENS) throw new Error("EACCES")
      return read(uri)
    })
    expect(await hit("acme.brand")).toBeUndefined()
  })

  it("follow a workspace token to what the active resolution gives it", async () => {
    list("@acme/tokens")
    stub.disk.set(
      TOKENS,
      json({
        acme: { text: { $value: "{ink}" } },
        base: color("#0055ff"),
      }),
    )
    stub.disk.set(
      "/repo/app/src/own.json",
      json({ ink: { $value: "{base}" }, base: color("#00ff00") }),
    )
    stub.emit("onDidChangeWorkspaceFolders")
    await buildWorkspaceIndex()
    setActiveSet([stub.Uri.file("/repo/app/src/own.json").toString()], true)
    expect((await hit("ink"))!.token.resolvedValue).toBe("#00ff00")
    expect((await hit("acme.text"))!.token.resolvedValue).toBe("#00ff00")
  })

  it("are watched for wherever Node looks, before any is there", () => {
    const watched: string[] = []
    const create = stub.workspace.createFileSystemWatcher
    vi.spyOn(stub.workspace, "createFileSystemWatcher").mockImplementation(((
      at: stub.RelativePattern,
    ) => {
      watched.push(`${at.baseUri.path} ${at.pattern.split("{")[0]}`)
      return create()
    }) as never)
    list("@acme/later")
    expect(watched).toEqual([
      "/repo/app **/node_modules/",
      "/repo node_modules",
      "/repo/node_modules ",
      "/ node_modules",
      "/node_modules ",
    ])
  })

  it("are read again when an install ends, and only while one is listed", async () => {
    const install = () =>
      stub.emit(
        "watcher.change",
        stub.Uri.file("/repo/app/node_modules/.package-lock.json"),
      )
    list("@acme/tokens")
    expect((await hit("acme.brand"))!.token.resolvedValue).toBe("#0055ff")
    stub.disk.set(TOKENS, json({ acme: { brand: color("#abcdef") } }))
    install()
    expect((await hit("acme.brand"))!.token.resolvedValue).toBe("#abcdef")
    expect(await hit("acme.ink")).toBeUndefined()
  })

  it("reach code: a hover on the exported name, landing in the package", async () => {
    list("@acme/tokens")
    registerExportFeatures(context as never)
    const { provider } = stub.providers.find(p => p.kind === "definition")!
    const text = "a { color: var(--acme-brand) }"
    const doc = stub.codeDocument(text, "css", "/repo/app/a.css")
    const target = await (
      provider as { provideDefinition: (...a: unknown[]) => Promise<never> }
    ).provideDefinition(doc, doc.positionAt(text.indexOf("--acme")), {
      isCancellationRequested: false,
    })
    expect((target as { uri: stub.Uri }).uri.path).toBe(TOKENS)
  })
})

describe("nothing edits a package", () => {
  type RenameProvider = {
    prepareRename(doc: unknown, at: unknown): unknown
    provideRenameEdits(
      doc: unknown,
      at: unknown,
      name: string,
    ): Promise<stub.WorkspaceEdit>
  }
  const refusal =
    '"acme.brand" is defined in an installed package, /repo/app/node_modules/@acme/tokens/dist/tokens.json, so it cannot be renamed here.'

  it("F2 in its own file is refused, and so is the visual editor's rename", async () => {
    list("@acme/tokens")
    registerRename(context as never)
    const provider = stub.renameProviders.at(-1) as RenameProvider
    const { doc } = stub.openDocument(TOKENS, stub.disk.get(TOKENS)!)
    const at = new stub.Position(0, doc.getText().indexOf('"brand"') + 1)
    expect(() => provider.prepareRename(doc, at)).toThrow(refusal)
    await expect(
      applyRename(doc as never, ["acme", "brand"], "main"),
    ).rejects.toThrow(refusal)
  })

  it("a rename of a workspace token leaves a package's references to that path", async () => {
    stub.disk.set(TOKENS, json({ acme: { ink: { $value: "{link}" } } }))
    list("@acme/tokens")
    registerRename(context as never)
    const provider = stub.renameProviders.at(-1) as RenameProvider
    const path = "/repo/app/src/own.json"
    const { doc } = stub.openDocument(path, stub.disk.get(path)!)
    const edit = await provider.provideRenameEdits(
      doc,
      new stub.Position(0, doc.getText().indexOf('"link"') + 1),
      "anchor",
    )
    expect(edit.replacements.map(r => r.uri.path)).toEqual([path])
  })
})
