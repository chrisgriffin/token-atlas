/**
 * "Write Files for Figma" (`src/host/figma.ts`): what it reads, the choices it
 * offers and the report. What goes in a file is `test/core/figma.test.ts`'s.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("vscode", () => import("./vscode-stub"))

import * as stub from "./vscode-stub"
import { MAX_SCAN_BYTES } from "../../src/core"
import { registerFigma } from "../../src/host/figma"
import {
  registerIndexInvalidation,
  setActiveSet,
} from "../../src/host/workspaceIndex"

const json = (v: unknown) => JSON.stringify(v)
const number = ($value: unknown) => ({ $type: "number", $value })
const OUT = "/repo/dist/figma/"

let context: { subscriptions: Array<{ dispose(): unknown }> }
let revealed: string[]
let messages: Array<{ kind: "info" | "error"; text: string; actions: string[] }>
/** The button to press on the next message. */
let press: string | undefined

beforeEach(() => {
  stub.reset()
  revealed = []
  messages = []
  press = undefined
  stub.workspace.workspaceFolders = [
    { uri: stub.Uri.file("/repo"), name: "repo", index: 0 },
  ]
  const answer =
    (kind: "info" | "error") =>
    async (text: string, ...actions: string[]) => {
      messages.push({ kind, text, actions })
      const chosen = press
      press = undefined
      return chosen
    }
  vi.spyOn(stub.window, "showInformationMessage").mockImplementation(
    answer("info") as never,
  )
  vi.spyOn(stub.window, "showErrorMessage").mockImplementation(
    answer("error") as never,
  )
  const execute = stub.commands.executeCommand
  vi.spyOn(stub.commands, "executeCommand").mockImplementation(
    async (id: string, ...args: unknown[]) => {
      if (id !== "revealFileInOS") return execute(id, ...args)
      revealed.push((args[0] as stub.Uri).path)
    },
  )
  context = { subscriptions: [] }
  setActiveSet([])
  registerIndexInvalidation(context as never)
  registerFigma(context as never)
})
afterEach(() => {
  for (const s of context.subscriptions) s.dispose()
  stub.workspace.workspaceFolders = []
  vi.restoreAllMocks()
})

const put = (files: Record<string, object>) => {
  for (const [path, tokens] of Object.entries(files))
    stub.disk.set(`/repo/${path}`, json(tokens))
  stub.emit("onDidChangeWorkspaceFolders")
}
const run = () => stub.commands.executeCommand("tokenAtlas.writeFigmaFiles")
const written = (name: string) =>
  JSON.parse(stub.disk.get(`${OUT}${name}.tokens.json`)!)
const report = () => stub.outputs.get("Token Atlas: Figma")!

describe("Write Files for Figma", () => {
  it("writes a file per theme and says what is in them", async () => {
    put({
      "light.json": { a: number(1), s: { $type: "shadow", $value: {} } },
      "dark.json": { a: number(0), s: { $type: "shadow", $value: {} } },
    })
    await run()
    expect([written("light").a.$value, written("dark").a.$value]).toEqual([
      1, 0,
    ])
    expect(messages).toEqual([
      {
        kind: "info",
        text: "Wrote 2 files for Figma, with 1 variable in each, in dist/figma. Left out: 1, listed in the report.",
        actions: ["Reveal Files", "Show Report"],
      },
    ])
    expect(report()).toMatchObject({
      text: expect.stringContaining("s  Figma has no variable of type shadow"),
      shown: false,
    })
  })

  it("names an earlier run's files, which would be modes in Figma too", async () => {
    put({ "a.json": { x: number(1) }, "b.json": { x: number(2) } })
    await run()
    stub.disk.delete("/repo/b.json")
    put({})
    await run()
    expect(messages[1].text).toBe(
      "Wrote 1 file for Figma, with 1 variable, in dist/figma. From an earlier run, not for Figma: a.tokens.json, b.tokens.json.",
    )
  })

  it("shows the report, or the files, when asked", async () => {
    put({ "t.json": { a: number(1) } })
    press = "Show Report"
    await run()
    expect(report().shown).toBe(true)
    expect(revealed).toEqual([])
    press = "Reveal Files"
    await run()
    expect(revealed).toEqual([`${OUT}default.tokens.json`])
    expect(messages[1].text).toBe(
      "Wrote 1 file for Figma, with 1 variable, in dist/figma.",
    )
  })

  it("reads unsaved text, a package's tokens and the settings", async () => {
    put({
      "t.json": { a: number(1) },
      "node_modules/acme/t.json": { acme: number(7) },
    })
    stub.settings.global = {
      packages: ["acme"],
      figmaFolder: "figma",
      rootFontSize: 10,
    }
    stub.emit("onDidChangeWorkspaceFolders")
    stub.openDocument(
      "/repo/t.json",
      json({
        a: number("{acme}"),
        gap: { $type: "dimension", $value: { value: 2, unit: "rem" } },
      }),
    )
    await run()
    const file = JSON.parse(stub.disk.get("/repo/figma/default.tokens.json")!)
    expect(file).toMatchObject({ a: number("{acme}"), acme: number(7) })
    expect(file.gap.$value.value).toBe(20)
    stub.settings.global = { rootFontSize: -1, packages: ["acme"] }
    await run()
    expect(written("default").gap.$value.value).toBe(32)
  })

  const resolver = (path: string) => ({
    version: "2025.10",
    resolutionOrder: [{ type: "set", name: "s", sources: [{ $ref: path }] }],
  })

  it("takes the themes from the resolver, and asks which of several", async () => {
    put({
      "themes/one.resolver.json": resolver("../t.json"),
      "t.json": { a: number(1) },
      "u.json": { a: number(2) },
    })
    await run()
    expect(written("default").a.$value).toBe(1)
    expect(report().text).toContain(
      "Not in the resolver, so not written: u.json.",
    )

    put({ "two.resolver.json": resolver("u.json") })
    await run() // cancelled
    expect(messages).toHaveLength(1)
    const [{ items }] = stub.prompts.quickPicks as Array<{
      items: Array<{ label: string }>
    }>
    expect(items.map(i => i.label)).toEqual([
      "themes/one.resolver.json",
      "two.resolver.json",
    ])
    stub.prompts.pickAnswer = items[1]
    await run()
    expect(written("default").a.$value).toBe(2)
  })

  it("says what is wrong with a resolver, and offers no files instead", async () => {
    put({
      "a.resolver.json": resolver("gone.json"),
      "t.json": { a: number(1) },
      "u.json": { b: number(1) },
    })
    await run()
    expect(messages).toEqual([
      {
        kind: "error",
        text: "a.resolver.json names gone.json, which cannot be read.",
        actions: [],
      },
    ])
    stub.disk.set("/repo/a.resolver.json", '{ "resolutionOrder": 1 }')
    stub.emit("onDidChangeWorkspaceFolders")
    await run()
    expect(messages[1].text).toMatch(/^a\.resolver\.json: /)
  })

  it("offers to choose the files when they split in two ways", async () => {
    put({
      "light.json": { a: number(1) },
      "dark.json": { a: number(0) },
      "cozy.json": { b: number(8) },
      "compact.json": { b: number(4) },
    })
    await run()
    expect(messages[0]).toMatchObject({
      kind: "error",
      text: expect.stringContaining("split into themes in more than one way"),
      actions: ["Choose Files…"],
    })
    expect(stub.prompts.quickPicks).toEqual([])
    press = "Choose Files…"
    await run() // cancelled at the list
    expect(stub.prompts.quickPicks).toHaveLength(1)
    expect([...stub.disk.keys()].some(p => p.startsWith(OUT))).toBe(false)
    press = "Choose Files…"
    stub.prompts.pickAnswer = [{ label: "light.json" }, { label: "dark.json" }]
    await run()
    expect(written("dark")).toMatchObject({ a: number(0) })
  })

  it("replaces no file that is not Figma's", async () => {
    put({ "t.json": { a: number(1) } })
    stub.disk.set(`${OUT}default.tokens.json`, "{}")
    await run()
    expect(messages[0].text).toMatch(
      /^dist\/figma\/default\.tokens\.json is not/,
    )
    vi.spyOn(stub.workspace.fs, "readDirectory").mockResolvedValue([
      ["default.tokens.json", stub.FileType.File],
    ])
    stub.disk.delete(`${OUT}default.tokens.json`)
    await expect(run()).rejects.toThrow() // listed, but it cannot be read
  })

  it("writes over its own file whatever the size, and passes a folder by", async () => {
    put({ "t.json": { a: number(1) } })
    await run()
    const own = stub.disk.get(`${OUT}default.tokens.json`)!
    stub.disk.set(`${OUT}default.tokens.json`, own + " ".repeat(MAX_SCAN_BYTES))
    stub.disk.set(`${OUT}old.tokens.json/x.txt`, "a folder")
    await run()
    expect(stub.disk.get(`${OUT}default.tokens.json`)).toBe(own)
    expect(messages.map(m => m.kind)).toEqual(["info", "info"])
    expect(messages[1].text).not.toContain("old.tokens.json")
  })

  it("works in one folder of several, and not without one", async () => {
    stub.workspace.workspaceFolders!.push({
      uri: stub.Uri.file("/other"),
      name: "other",
      index: 1,
    })
    put({ "t.json": { a: number(1) } })
    stub.disk.set("/other/u.json", json({ a: number(2) }))
    await run() // cancelled
    expect(messages).toEqual([])
    vi.spyOn(stub.window, "showWorkspaceFolderPick").mockResolvedValue({
      uri: stub.Uri.file("/other"),
    })
    await run()
    expect(
      JSON.parse(stub.disk.get("/other/dist/figma/default.tokens.json")!).a,
    ).toEqual(number(2))
    stub.workspace.workspaceFolders = undefined
    await run()
    expect(messages).toHaveLength(1)
  })

  it("throws on what is not a refusal", async () => {
    put({ "t.json": { a: number(1) } })
    vi.spyOn(stub.workspace.fs, "writeFile").mockRejectedValue(
      new Error("disk full"),
    )
    await expect(run()).rejects.toThrow("disk full")
  })
})
