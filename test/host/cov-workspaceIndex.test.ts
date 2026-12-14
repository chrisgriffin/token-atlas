/**
 * The workspace index (`workspaceIndex.ts`) against the stand-in `vscode`
 * module: the active set and its scoping, resolver resolutions, discovery's
 * failures and limits, the file events that move a file in or out, and the
 * locations go-to-definition and the outline are built from. Its cost per
 * event is pinned in `workspaceIndex.test.ts`.
 */
import { beforeEach, describe, expect, it, vi } from "vitest"
import type { Uri } from "vscode"

vi.mock("vscode", () => import("./vscode-stub"))

import * as stub from "./vscode-stub"
import { parseResolver } from "../../src/core"
import {
  activeResolution,
  activeSet,
  activeSetOrdered,
  buildWorkspaceIndex,
  definitionLocation,
  entriesFor,
  findResolverFiles,
  findTokenFiles,
  inPrecedenceOrder,
  invalidateWorkspaceIndex,
  keyRange,
  localScopeFor,
  memberRange,
  onDidInvalidateWorkspaceIndex,
  originLocation,
  readCapped,
  registerIndexInvalidation,
  rowTarget,
  setActiveSet,
  tokenScopeAt,
} from "../../src/host/workspaceIndex"

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
/** A stub URI, typed as the host functions take it. */
const uri = (path: string) => stub.Uri.file(path) as unknown as Uri
const key = (path: string) => uri(path).toString()
const tokens = (value: unknown) => JSON.stringify(value)
const num = (n: number) => ({ $type: "number", $value: n })

/** The index's keys, each with the file it came from. */
async function indexed(): Promise<Record<string, string>> {
  const out: Record<string, string> = {}
  for (const [k, hit] of await buildWorkspaceIndex()) out[k] = hit.uri.path
  return out
}

/** Counts invalidations from here on. */
function listen() {
  let fired = 0
  onDidInvalidateWorkspaceIndex(() => fired++)
  return () => fired
}

let context: { subscriptions: Array<{ dispose(): unknown }> }

beforeEach(() => {
  stub.reset()
  setActiveSet([])
  invalidateWorkspaceIndex()
  context = { subscriptions: [] }
})

describe("the active set", () => {
  it("scopes a file's own keys to the groups the set names", () => {
    setActiveSet([`${key("/ws/a.json")}#brand`])
    const scope = localScopeFor(uri("/ws/a.json"))!
    expect(scope("brand.ink")).toBe(true)
    expect(scope("other.ink")).toBe(false)
    expect(localScopeFor(uri("/ws/b.json"))).toBeUndefined()
    expect(activeSet()).toEqual([`${key("/ws/a.json")}#brand`])
    expect(activeSetOrdered()).toBe(false)
  })

  it("leaves out files and groups the set does not name", async () => {
    stub.disk.set(
      "/ws/a.json",
      tokens({ brand: { x: num(1) }, other: { y: num(2) } }),
    )
    stub.disk.set("/ws/b.json", tokens({ z: num(3) }))
    setActiveSet([`${key("/ws/a.json")}#brand`])
    expect(await indexed()).toEqual({ "brand.x": "/ws/a.json" })
  })

  it("orders a resolver resolution's sources first, highest precedence first", () => {
    setActiveSet([key("/ws/b.json"), `${key("/ws/a.json")}#/x`], true)
    expect(activeSetOrdered()).toBe(true)
    const files = ["/ws/a.json", "/ws/b.json", "/ws/c.json", "/ws/0.json"].map(
      p => ({ uri: uri(p) }),
    )
    expect(inPrecedenceOrder(files).map(f => f.uri.path)).toEqual([
      "/ws/b.json",
      "/ws/a.json",
      "/ws/c.json",
      "/ws/0.json",
    ])
  })

  it("is unordered when it is empty, even when asked to be ordered", () => {
    setActiveSet([], true)
    expect(activeSetOrdered()).toBe(false)
  })
})

describe("a resolver resolution's entries", () => {
  it("names whole files, parts of files, and parts of the resolver itself", () => {
    const resolver = parseResolver(
      JSON.stringify({
        version: "2025.10",
        sets: {
          files: {
            sources: [
              { $ref: "base.json" },
              { $ref: "theme/modes.json#/dark" },
            ],
          },
          inline: { sources: [{ radius: { card: num(8) } }] },
        },
        resolutionOrder: [{ $ref: "#/sets/files" }, { $ref: "#/sets/inline" }],
      }),
    ).resolver!
    expect(entriesFor(uri("/ws/r/tokens.resolver.json"), resolver, {})).toEqual(
      [
        `${key("/ws/r/tokens.resolver.json")}#/sets/inline/sources/0`,
        `${key("/ws/r/theme/modes.json")}#/dark`,
        key("/ws/r/base.json"),
      ],
    )
  })
})

const RESOLVER = "/ws/tokens.resolver.json"
const resolverText = (refs: string[]) =>
  JSON.stringify({
    version: "2025.10",
    sets: { all: { sources: refs.map(r => ({ $ref: r })) } },
    resolutionOrder: [{ $ref: "#/sets/all" }],
  })

describe("a resolver resolution as the active set", () => {
  beforeEach(() => {
    stub.disk.set("/ws/base.json", tokens({ a: num(1), shared: num(1) }))
    stub.disk.set(
      "/ws/modes.json",
      tokens({ dark: { shared: num(2), b: num(2) }, light: { c: num(3) } }),
    )
    stub.disk.set(RESOLVER, resolverText(["base.json", "modes.json#/dark"]))
  })

  it("indexes its sources, the last one winning a shared path", async () => {
    await findResolverFiles()
    setActiveSet([], false, { resolver: key(RESOLVER) })
    expect(activeResolution()).toEqual({ resolver: key(RESOLVER) })
    expect(activeSet()).toEqual([
      `${key("/ws/modes.json")}#/dark`,
      key("/ws/base.json"),
    ])
    const index = await buildWorkspaceIndex()
    expect(index.get("shared")!.uri.path).toBe("/ws/modes.json")
    expect(index.get("shared")!.base).toEqual(["dark"])
    expect(index.get("shared")!.token.sourceFile).toBe("modes.json#/dark")
    expect(index.get("a")!.base).toBeUndefined()
    expect(index.has("c")).toBe(false)
  })

  it("keeps the sources it had while the resolver is not scanned yet", () => {
    setActiveSet(["x"], false, { resolver: key(RESOLVER) })
    expect(activeSet()).toEqual(["x"])
  })

  it("skips a source no file was found for, or whose pointer leads nowhere", async () => {
    stub.disk.set(
      RESOLVER,
      resolverText(["base.json", "missing.json", "modes.json#/nowhere"]),
    )
    await findResolverFiles()
    setActiveSet([], false, { resolver: key(RESOLVER), input: {} })
    expect(await indexed()).toEqual({
      a: "/ws/base.json",
      shared: "/ws/base.json",
    })
  })

  it("re-reads its sources when the resolver is edited", async () => {
    registerIndexInvalidation(context as never)
    const editor = stub.openDocument(RESOLVER, stub.disk.get(RESOLVER)!)
    await findResolverFiles()
    setActiveSet([], false, { resolver: key(RESOLVER) })
    editor.edit(resolverText(["base.json"]))
    expect(activeSet()).toEqual([key("/ws/base.json")])
  })

  it("keeps a resolver mid-edit a resolver, resolving to its last good text", async () => {
    registerIndexInvalidation(context as never)
    const editor = stub.openDocument(RESOLVER, stub.disk.get(RESOLVER)!)
    await findResolverFiles()
    setActiveSet([], false, { resolver: key(RESOLVER) })
    editor.edit(`${resolverText(["base.json"])} trailing`)
    expect((await findResolverFiles()).map(f => f.uri.path)).toEqual([RESOLVER])
    expect(activeSet()).toEqual([
      `${key("/ws/modes.json")}#/dark`,
      key("/ws/base.json"),
    ])
  })

  it("fills in a source's $extends from another source", async () => {
    stub.disk.set("/ws/base.json", tokens({ palette: { ink: num(1) } }))
    stub.disk.set(
      "/ws/modes.json",
      tokens({ dark: { theme: { $extends: "{palette}", own: num(2) } } }),
    )
    await findResolverFiles()
    setActiveSet([], false, { resolver: key(RESOLVER) })
    const index = await buildWorkspaceIndex()
    expect(index.get("theme.ink")!.token.inheritedFrom).toBe("palette.ink")
    expect(index.get("theme.ink")!.base).toEqual(["dark"])
  })
})

describe("$extends across files", () => {
  it("fills in a group extending one in another file, for the groups the set keeps", async () => {
    stub.disk.set("/ws/a.json", tokens({ base: { ink: num(1) } }))
    stub.disk.set(
      "/ws/b.json",
      tokens({
        x: { $extends: "{base}", own: num(2) },
        y: { $extends: "{base}", own: num(3) },
      }),
    )
    setActiveSet([key("/ws/a.json"), `${key("/ws/b.json")}#x`])
    const index = await indexed()
    expect(index).toEqual({
      "base.ink": "/ws/a.json",
      "x.own": "/ws/b.json",
      "x.ink": "/ws/b.json",
    })
  })
})

describe("discovery", () => {
  it("finds nothing when the search fails, and searches again next time", async () => {
    stub.disk.set("/ws/a.json", tokens({ a: num(1) }))
    const findFiles = vi
      .spyOn(stub.workspace, "findFiles")
      .mockRejectedValueOnce(new Error("search failed"))
    try {
      expect(await findTokenFiles()).toEqual([])
      expect((await findTokenFiles()).map(f => f.uri.path)).toEqual([
        "/ws/a.json",
      ])
    } finally {
      findFiles.mockRestore()
    }
  })

  it("skips a file over the size cap, in code-point order whatever order the search returns", async () => {
    stub.disk.set("/ws/c.json", tokens({ c: num(1) }))
    stub.disk.set(
      "/ws/big.json",
      `{"$value": "${"x".repeat(2 * 1024 * 1024)}"}`,
    )
    stub.disk.set("/ws/b.json", tokens({ b: num(1) }))
    stub.disk.set("/ws/a.json", tokens({ a: num(1) }))
    expect((await findTokenFiles()).map(f => f.uri.path)).toEqual([
      "/ws/a.json",
      "/ws/b.json",
      "/ws/c.json",
    ])
  })

  it("passes no exclude when tokenAtlas.exclude is empty", async () => {
    stub.settings.global.exclude = []
    await findTokenFiles()
    expect(stub.stats.findFilesArgs).toEqual([
      {
        include: expect.objectContaining({
          pattern: "{**/*.json,**/*.tokens}",
        }),
        exclude: null,
      },
    ])
  })

  it("searches no folders when the workspace has none", async () => {
    stub.workspace.workspaceFolders = undefined
    expect(await findTokenFiles()).toEqual([])
  })

  it("keeps no result of a scan a rescan overtook, and builds from it once", async () => {
    stub.disk.set("/ws/a.json", tokens({ a: num(1) }))
    const first = buildWorkspaceIndex()
    invalidateWorkspaceIndex()
    expect([...(await first).keys()]).toEqual(["a"])
    stub.disk.set("/ws/a.json", tokens({ b: num(1) }))
    expect([...(await buildWorkspaceIndex()).keys()]).toEqual(["b"])
  })
})

describe("reading a file", () => {
  it("reads a file, and nothing for one that is gone", async () => {
    stub.disk.set("/ws/a.json", "{}")
    expect(await readCapped(uri("/ws/a.json"))).toBe("{}")
    expect(await readCapped(uri("/ws/gone.json"))).toBeUndefined()
  })
})

describe("the tokens around an offset", () => {
  it("is the inline source the offset is in, in a resolver", () => {
    const text = JSON.stringify({
      version: "2025.10",
      sets: { inline: { sources: [{ radius: { card: num(8) } }] } },
      resolutionOrder: [{ $ref: "#/sets/inline" }],
    })
    const doc = stub.openDocument("/ws/r.resolver.json", text).doc
    const inside = text.indexOf('"card"')
    expect(tokenScopeAt(doc as never, inside)).toMatchObject({
      path: ["sets", "inline", "sources", 0],
    })
    expect(tokenScopeAt(doc as never, 1)).toBeUndefined()
  })

  it("is nothing in a file that is neither tokens nor a resolver", () => {
    const doc = stub.openDocument("/ws/plain.json", '{"a": 1}').doc
    expect(tokenScopeAt(doc as never, 1)).toBeUndefined()
  })
})

describe("locations", () => {
  const TEXT = tokens({ color: { ink: { $type: "color", $value: "#000" } } })
  const at = (needle: string) => new stub.Position(0, TEXT.indexOf(needle))

  it("has no key range or member range in an empty document, or for a missing path", () => {
    const empty = stub.openDocument("/ws/empty.json", "").doc
    expect(keyRange(empty as never, ["a"])).toBeUndefined()
    expect(memberRange(empty as never, ["a"])).toBeUndefined()
    const doc = stub.openDocument("/ws/a.json", TEXT).doc
    expect(memberRange(doc as never, ["nope"])).toBeUndefined()
  })

  it("spans a member from its key through its value, and the whole root for no path", () => {
    const doc = stub.openDocument("/ws/a.json", TEXT).doc
    expect(memberRange(doc as never, ["color", "ink"])).toEqual({
      selection: new stub.Range(
        at('"ink"'),
        new stub.Position(0, TEXT.indexOf('"ink"') + 5),
      ),
      full: new stub.Range(at('"ink"'), new stub.Position(0, TEXT.length - 2)),
    })
    expect(memberRange(doc as never, [])).toEqual({
      selection: new stub.Range(
        new stub.Position(0, 0),
        new stub.Position(0, TEXT.length),
      ),
      full: new stub.Range(
        new stub.Position(0, 0),
        new stub.Position(0, TEXT.length),
      ),
    })
  })

  it("goes to the top of the file for a token whose key is gone", async () => {
    stub.disk.set("/ws/a.json", TEXT)
    const index = await buildWorkspaceIndex()
    const hit = index.get("color.ink")!
    const moved = { ...hit, token: { ...hit.token, path: ["gone"] } }
    expect(await definitionLocation(moved)).toEqual(
      new stub.Location(
        stub.Uri.file("/ws/a.json"),
        new stub.Position(0, 0) as never,
      ),
    )
  })

  it("goes from an inherited token to the key it was copied from", async () => {
    stub.disk.set("/ws/a.json", tokens({ base: { ink: num(1) } }))
    stub.disk.set(
      "/ws/b.json",
      tokens({ theme: { $extends: "{base}", own: num(2) } }),
    )
    const index = await buildWorkspaceIndex()
    const hit = index.get("theme.ink")!
    const text = stub.disk.get("/ws/a.json")!
    const start = text.indexOf('"ink"')
    expect(await definitionLocation(hit)).toEqual(
      new stub.Location(
        stub.Uri.file("/ws/a.json"),
        new stub.Range(
          new stub.Position(0, start),
          new stub.Position(0, start + 5),
        ),
      ),
    )
  })

  it("finds an origin in its own file first, then the index, else the top of the file", async () => {
    stub.disk.set("/ws/a.json", tokens({ base: { ink: num(1) } }))
    stub.disk.set(
      "/ws/b.json",
      tokens({ theme: { $extends: "{base}", own: num(2) } }),
    )
    const a = stub.disk.get("/ws/a.json")!
    const start = a.indexOf('"ink"')
    const inA = new stub.Location(
      stub.Uri.file("/ws/a.json"),
      new stub.Range(
        new stub.Position(0, start),
        new stub.Position(0, start + 5),
      ),
    )
    expect(await originLocation(uri("/ws/a.json"), "base.ink")).toEqual(inA)
    expect(await originLocation(uri("/ws/b.json"), "base.ink")).toEqual(inA)
    const top = new stub.Location(
      stub.Uri.file("/ws/b.json"),
      new stub.Position(0, 0) as never,
    )
    expect(await originLocation(uri("/ws/b.json"), "nowhere")).toEqual(top)
    // An inherited token is never anyone's origin.
    expect(await originLocation(uri("/ws/a.json"), "theme.ink")).toEqual(
      new stub.Location(
        stub.Uri.file("/ws/a.json"),
        new stub.Position(0, 0) as never,
      ),
    )
  })
})

describe("file events", () => {
  beforeEach(() => {
    stub.disk.set("/ws/a.json", tokens({ a: num(1) }))
    stub.disk.set("/ws/r.json", resolverText(["a.json"]))
    stub.disk.set("/ws/plain.json", '{"plain": true}')
    registerIndexInvalidation(context as never)
  })

  it("takes a write to a found file from disk, telling listeners once typing would pause", async () => {
    await buildWorkspaceIndex()
    const fired = listen()
    stub.disk.set("/ws/a.json", tokens({ b: num(1) }))
    stub.emit("watcher.change", uri("/ws/a.json"))
    await sleep(150)
    expect(Object.keys(await indexed())).toEqual(["b"])
    expect(fired()).toBe(1)
  })

  it("ignores a write to a found file that is open: its buffer speaks for it", async () => {
    stub.openDocument("/ws/a.json", stub.disk.get("/ws/a.json")!)
    await buildWorkspaceIndex()
    stub.disk.set("/ws/a.json", tokens({ b: num(1) }))
    stub.emit("watcher.change", uri("/ws/a.json"))
    await sleep(20)
    expect(Object.keys(await indexed())).toEqual(["a"])
  })

  it("ignores a write that changes nothing", async () => {
    await buildWorkspaceIndex()
    const fired = listen()
    stub.emit("watcher.change", uri("/ws/a.json"))
    await sleep(150)
    expect(fired()).toBe(0)
  })

  it("drops a write a rescan overtook while it read the file", async () => {
    await buildWorkspaceIndex()
    stub.disk.set("/ws/a.json", tokens({ b: num(1) }))
    stub.emit("watcher.change", uri("/ws/a.json"))
    invalidateWorkspaceIndex()
    const fired = listen()
    await sleep(150)
    expect(fired()).toBe(0)
    expect(Object.keys(await indexed())).toEqual(["b"])
  })

  it("rescans for a new .tokens file, and for a written file that now holds tokens", async () => {
    await buildWorkspaceIndex()
    stub.disk.set("/ws/new.tokens", tokens({ n: num(1) }))
    stub.emit("watcher.create", uri("/ws/new.tokens"))
    await sleep(20)
    expect(Object.keys(await indexed()).sort()).toEqual(["a", "n"])
    stub.disk.set("/ws/later.json", tokens({ l: num(1) }))
    stub.emit("watcher.change", uri("/ws/later.json"))
    await sleep(20)
    expect(Object.keys(await indexed()).sort()).toEqual(["a", "l", "n"])
  })

  it("rescans for a new resolver, and ignores a new file it cannot read", async () => {
    await buildWorkspaceIndex()
    stub.disk.set("/ws/r2.json", resolverText([]))
    stub.emit("watcher.create", uri("/ws/r2.json"))
    await sleep(20)
    expect((await findResolverFiles()).map(f => f.uri.path)).toEqual([
      "/ws/r.json",
      "/ws/r2.json",
    ])
    const before = stub.stats.findFiles
    stub.emit("watcher.change", uri("/ws/unreadable.json"))
    await sleep(20)
    await findTokenFiles()
    expect(stub.stats.findFiles).toBe(before)
  })

  it("drops a deleted file, rescans for a deleted folder holding found files, and ignores any other delete", async () => {
    await buildWorkspaceIndex()
    stub.emit("watcher.delete", uri("/ws/a.json"))
    await sleep(150)
    expect(await indexed()).toEqual({})
    // Once gone it is no longer a candidate: deleting it again does nothing.
    stub.emit("watcher.delete", uri("/ws/a.json"))
    const searches = stub.stats.findFiles
    stub.emit("watcher.delete", uri("/ws/elsewhere"))
    await findTokenFiles()
    expect(stub.stats.findFiles).toBe(searches)
    stub.disk.set("/ws/sub/b.json", tokens({ b: num(1) }))
    invalidateWorkspaceIndex()
    await buildWorkspaceIndex()
    stub.disk.delete("/ws/sub/b.json")
    stub.emit("watcher.delete", uri("/ws/sub"))
    // The rescan reads a.json back: only its delete event was fired.
    expect(Object.keys(await indexed())).toEqual(["a"])
    expect(stub.stats.findFiles).toBe(searches + 2)
  })

  it("rescans for any delete before the first scan", async () => {
    stub.emit("watcher.delete", uri("/ws/whatever"))
    const fired = listen()
    stub.emit("watcher.delete", uri("/ws/whatever"))
    expect(fired()).toBe(1)
  })

  it("leaves a deleted file that held nothing alone", async () => {
    await buildWorkspaceIndex()
    const fired = listen()
    stub.emit("watcher.delete", uri("/ws/plain.json"))
    await sleep(150)
    expect(fired()).toBe(0)
  })

  it("takes the disk's text back when a found file closes unsaved", async () => {
    const editor = stub.openDocument("/ws/a.json", stub.disk.get("/ws/a.json")!)
    await buildWorkspaceIndex()
    editor.edit(tokens({ typed: num(1) }))
    expect(Object.keys(await indexed())).toEqual(["typed"])
    editor.close()
    await sleep(20)
    expect(Object.keys(await indexed())).toEqual(["a"])
  })

  it("ignores a close of a file the scan did not find", async () => {
    await buildWorkspaceIndex()
    const fired = listen()
    stub.openDocument("/ws/other.txt", "x", "plaintext").close()
    await sleep(150)
    expect(fired()).toBe(0)
  })

  it("leaves a found file that is open again by the time its close is read", async () => {
    const editor = stub.openDocument("/ws/a.json", stub.disk.get("/ws/a.json")!)
    await buildWorkspaceIndex()
    editor.edit(tokens({ typed: num(1) }))
    editor.close()
    stub.openDocument("/ws/a.json", tokens({ typed: num(1) }))
    await sleep(20)
    expect(Object.keys(await indexed())).toEqual(["typed"])
  })

  it("rescans when tokenAtlas.include or tokenAtlas.exclude changes, and not for other settings", async () => {
    await buildWorkspaceIndex()
    const searches = stub.stats.findFiles
    stub.emit("onDidChangeConfiguration", {
      affectsConfiguration: (s: string) => s === "tokenAtlas.unusedTokens",
    })
    await findTokenFiles()
    expect(stub.stats.findFiles).toBe(searches)
    stub.emit("onDidChangeConfiguration", {
      affectsConfiguration: (s: string) => s === "tokenAtlas.exclude",
    })
    await findTokenFiles()
    expect(stub.stats.findFiles).toBe(searches + 1)
  })

  it("rescans when the workspace folders change", async () => {
    await buildWorkspaceIndex()
    const searches = stub.stats.findFiles
    stub.workspace.workspaceFolders = undefined
    stub.emit("onDidChangeWorkspaceFolders", {})
    expect(await findTokenFiles()).toEqual([])
    expect(stub.stats.findFiles).toBe(searches)
  })

  it("disposes its watchers and pending notice", () => {
    for (const s of context.subscriptions) s.dispose()
  })
})

describe("a right-click's row", () => {
  it("is the uri and path of the row, and nothing for anything else", () => {
    expect(rowTarget({ uri: key("/ws/a.json"), path: ["a", 1] })).toEqual({
      uri: uri("/ws/a.json"),
      path: ["a", "1"],
    })
    expect(rowTarget(undefined)).toBeUndefined()
    expect(rowTarget("x")).toBeUndefined()
    expect(rowTarget({ uri: "", path: [] })).toBeUndefined()
    expect(rowTarget({ uri: key("/ws/a.json") })).toBeUndefined()
  })
})
