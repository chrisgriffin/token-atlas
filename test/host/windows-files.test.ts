/**
 * Files as Windows tools leave them (#176): saved with a byte order mark,
 * which VS Code strips from an open file and a read from disk must too, and
 * named in another letter case than a resolver writes.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("vscode", () => import("./vscode-stub"))

import * as stub from "./vscode-stub"
import { registerDiagnostics } from "../../src/host/diagnostics"
import { registerCodeUsageInvalidation } from "../../src/host/codeUsages"
import { applyRename } from "../../src/host/rename"
import {
  buildWorkspaceIndex,
  invalidateWorkspaceIndex,
  registerIndexInvalidation,
  setActiveSet,
} from "../../src/host/workspaceIndex"

const BOM = "\uFEFF"
const TOKENS = '{"color":{"$type":"color","ink":{"$value":"#000000"}}}'
const RESOLVER = (ref: string) =>
  `{"version":"2025.10","resolutionOrder":[{"type":"set","name":"a","sources":[{"$ref":"${ref}"}]}]}`

let subscriptions: Array<{ dispose(): unknown }>
beforeEach(() => {
  stub.reset()
  setActiveSet([])
  subscriptions = []
  const context = { subscriptions } as never
  registerIndexInvalidation(context)
  registerCodeUsageInvalidation(context)
  stub.emit("onDidChangeWorkspaceFolders")
  invalidateWorkspaceIndex()
})

afterEach(() => {
  for (const s of subscriptions) s.dispose()
  vi.restoreAllMocks()
})

/** What the named collection shows on `path`, once it has looked. */
async function shown(collection: string, path: string): Promise<string[]> {
  registerDiagnostics({ subscriptions } as never)
  return vi.waitFor(() => {
    const found = stub.collections.get(collection)?.get(`file://${path}`)
    expect(found).toBeDefined()
    return found!.map(d => d.message)
  })
}

describe("a closed file saved with a byte order mark", () => {
  it("puts its tokens in the index", async () => {
    stub.disk.set("/ws/marked.json", BOM + TOKENS)
    expect([...(await buildWorkspaceIndex()).keys()]).toEqual(["color.ink"])
  })

  it("is read as a resolver", async () => {
    stub.disk.set("/ws/a.json", TOKENS)
    stub.disk.set("/ws/b.json", TOKENS.replace("ink", "other"))
    stub.disk.set("/ws/app.resolver.json", BOM + RESOLVER("b.json"))
    await buildWorkspaceIndex()
    setActiveSet([], true, { resolver: "file:///ws/app.resolver.json" })
    expect([...(await buildWorkspaceIndex()).keys()]).toEqual(["color.other"])
  })

  it("has a use on its first line renamed", async () => {
    stub.disk.set("/ws/a.css", `${BOM}.a{color:var(--color-ink)}`)
    const { doc } = stub.openDocument("/ws/marked.json", TOKENS)
    // As VS Code opens it, without the mark.
    const css = stub.codeDocument(
      ".a{color:var(--color-ink)}",
      "css",
      "/ws/a.css",
    )
    const open = stub.workspace.openTextDocument
    vi.spyOn(stub.workspace, "openTextDocument").mockImplementation(
      async uri => (uri.path === "/ws/a.css" ? (css as never) : open(uri)),
    )
    const apply = vi
      .spyOn(stub.workspace, "applyEdit")
      .mockResolvedValue(true as never)
    await applyRename(doc as never, ["color", "ink"], "text", undefined, false)
    const inCode = apply.mock.calls[0][0].replacements.filter(
      r => r.uri.path === "/ws/a.css",
    )
    expect(inCode.map(r => r.content)).toEqual(["text"])
  })

  it("is read as the lint config", async () => {
    const config = { naming: { case: "kebab-case" } }
    stub.disk.set("/ws/token-atlas.lint.json", BOM + JSON.stringify(config))
    stub.openDocument("/ws/t.json", TOKENS.replace("ink", "Dark_Ink"))
    expect(await shown("token-atlas", "/ws/t.json")).toContainEqual(
      expect.stringContaining("Dark_Ink"),
    )
  })
})

describe("a resolver that names a file in another letter case", () => {
  it("says so where the disk opens the file anyway", async () => {
    stub.disk.set("/ws/theme/dark.json", TOKENS)
    stub.disk.set("/ws/theme/light.json", TOKENS)
    const read = stub.workspace.fs.readFile
    vi.spyOn(stub.workspace.fs, "readFile").mockImplementation(uri =>
      read(stub.Uri.file(uri.path.toLowerCase())),
    )
    stub.openDocument("/ws/app.resolver.json", RESOLVER("Theme/Dark.json"))
    stub.openDocument("/ws/ok.resolver.json", RESOLVER("theme/light.json"))
    expect(
      await shown("token-atlas-resolver", "/ws/app.resolver.json"),
    ).toEqual([
      "File not found: Theme/Dark.json. The file is named theme/dark.json, in different letter case.",
    ])
    expect(await shown("token-atlas-resolver", "/ws/ok.resolver.json")).toEqual(
      [],
    )
  })
})
