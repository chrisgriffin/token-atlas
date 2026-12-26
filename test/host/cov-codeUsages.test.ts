/**
 * Where tokens are used in exported code, against the stand-in `vscode`
 * module: what `codeUsages` finds, what it reads to find it, and what makes
 * it read again.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("vscode", () => import("./vscode-stub"))

import * as stub from "./vscode-stub"
import {
  codeUsages,
  onDidChangeCodeUsages,
  registerCodeUsageInvalidation,
} from "../../src/host/codeUsages"

type Disposable = { dispose(): void }
let context: { subscriptions: Disposable[] }
let changes: number

const SCSS =
  ".x { color: var(--color-brand); }\n:root { --color-brand: red; }\n"

/** Searches and reads since the last call. */
function work() {
  const done = {
    findFiles: stub.stats.findFiles,
    readFile: stub.stats.readFile,
  }
  stub.stats.findFiles = stub.stats.readFile = 0
  return done
}

/** Each usage as `path line:character+length`, declarations marked. */
const where = (usages: Awaited<ReturnType<typeof codeUsages>>) =>
  Object.fromEntries(
    [...usages].map(([key, list]) => [
      key,
      list.map(({ location: { uri, range }, declaration }) => {
        const s = range.start as stub.Position
        const e = range.end as stub.Position
        return `${uri.path} ${s.line}:${s.character}-${e.line}:${e.character}${declaration ? " decl" : ""}`
      }),
    ]),
  )

beforeEach(() => {
  stub.reset()
  context = { subscriptions: [] }
  registerCodeUsageInvalidation(context as never)
  // Drop what an earlier test scanned.
  stub.emit("onDidChangeWorkspaceFolders", {})
  changes = 0
  context.subscriptions.push(onDidChangeCodeUsages(() => changes++))
  work()
})

afterEach(() => {
  for (const d of context.subscriptions) d.dispose()
})

describe("codeUsages", () => {
  it("finds each use and declaration on disk and in an open buffer, reading each file once", async () => {
    stub.disk.set("/ws/a.scss", SCSS)
    stub.disk.set("/ws/b.less", "")
    stub.openDocument(
      "/ws/b.less",
      ".y { color: var(--color-brand); }\n",
      "less",
    )
    // Over the size cap: read as empty, never as tokens.
    stub.disk.set(
      "/ws/huge.scss",
      `/* ${"x".repeat(3 * 1024 * 1024)} */ var(--color-brand)`,
    )
    stub.disk.set("/ws/c.scss", ".z { color: var(--unrelated); }\n")

    const found = await codeUsages(["color.brand", "space.none"])
    expect(where(found)).toEqual({
      "color.brand": [
        "/ws/a.scss 0:16-0:29",
        "/ws/a.scss 1:8-1:21 decl",
        "/ws/b.less 0:16-0:29",
      ],
    })
    // b.less is open, so its buffer is read; huge.scss is never read at all.
    expect(work()).toEqual({ findFiles: 1, readFile: 2 })

    await codeUsages(["color.brand"])
    expect(work()).toEqual({ findFiles: 0, readFile: 0 })
  })

  it("stops between files once cancelled", async () => {
    stub.disk.set("/ws/a.scss", SCSS)
    expect(
      await codeUsages(["color.brand"], {
        isCancellationRequested: true,
      } as never),
    ).toEqual(new Map())
  })

  it("finds nothing when the search fails, and searches again next time", async () => {
    stub.disk.set("/ws/a.scss", SCSS)
    const search = vi
      .spyOn(stub.workspace, "findFiles")
      .mockRejectedValueOnce(new Error("search failed"))
    expect(await codeUsages(["color.brand"])).toEqual(new Map())
    expect(Object.keys(where(await codeUsages(["color.brand"])))).toEqual([
      "color.brand",
    ])
    expect(search).toHaveBeenCalledTimes(2)
    search.mockRestore()
  })

  it("searches with no exclude when tokenAtlas.exclude is empty, and the defaults otherwise", async () => {
    stub.settings.global.exclude = []
    await codeUsages([])
    expect(stub.stats.findFilesArgs).toEqual([
      {
        include:
          "**/*.{css,scss,sass,less,js,jsx,mjs,cjs,ts,tsx,mts,cts,html,htm,vue,svelte,astro}",
        exclude: null,
      },
    ])
    stub.settings.global.exclude = ["**/vendor/**"]
    stub.emit("onDidChangeConfiguration", {
      affectsConfiguration: (s: string) => s === "tokenAtlas.exclude",
    })
    await codeUsages([])
    expect(stub.stats.findFilesArgs[1]).toEqual({
      include:
        "**/*.{css,scss,sass,less,js,jsx,mjs,cjs,ts,tsx,mts,cts,html,htm,vue,svelte,astro}",
      exclude: "{**/vendor/**}",
    })
  })
})

describe("invalidation", () => {
  beforeEach(async () => {
    stub.disk.set("/ws/a.scss", SCSS)
    await codeUsages(["color.brand"])
    work()
    changes = 0
  })

  it("rescans only a file written on disk", async () => {
    stub.disk.set("/ws/a.scss", ".x {}\n")
    stub.emit("watcher.change", stub.Uri.file("/ws/a.scss"))
    expect(changes).toBe(1)
    expect(await codeUsages(["color.brand"])).toEqual(new Map())
    expect(work()).toEqual({ findFiles: 0, readFile: 1 })
  })

  it("searches again when a file is created or deleted, or the folders change", async () => {
    for (const event of [
      "watcher.create",
      "watcher.delete",
      "onDidChangeWorkspaceFolders",
    ]) {
      stub.emit(event, stub.Uri.file("/ws/new.scss"))
      await codeUsages(["color.brand"])
      expect(work()).toEqual({ findFiles: 1, readFile: 1 })
    }
    expect(changes).toBe(3)
  })

  it("rescans a code buffer as it is typed in, and ignores other documents and settings", async () => {
    const editor = stub.openDocument("/ws/a.scss", SCSS, "scss")
    editor.edit(".x {}\n")
    expect(changes).toBe(1)
    expect(await codeUsages(["color.brand"])).toEqual(new Map())

    stub.openDocument("/ws/t.json", "{}").edit('{"a": 1}')
    stub.emit("onDidChangeConfiguration", {
      affectsConfiguration: (s: string) => s === "tokenAtlas.include",
    })
    expect(changes).toBe(1)
    await codeUsages(["color.brand"])
    expect(work()).toEqual({ findFiles: 0, readFile: 0 })
  })
})
