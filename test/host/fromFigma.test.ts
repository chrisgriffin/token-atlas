/**
 * "Bring Changes Back from Figma" (`src/host/figma.ts`): the files it asks for,
 * the list of changes, and what the accepted ones write. What counts as a change
 * is `test/core/fromFigma.test.ts`'s.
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
const EXPORT = "/home/me/Downloads/Tokens"

interface Row {
  label: string
  description?: string
  detail?: string
  picked?: boolean
}
let context: { subscriptions: Array<{ dispose(): unknown }> }
let messages: string[]
let press: string | undefined
/** What the open dialog answers. */
let picked: stub.Uri[] | undefined
/** Which rows of the list stay ticked; undefined cancels it. */
let keep: ((row: Row) => boolean) | undefined
let rows: Row[]

beforeEach(() => {
  stub.reset()
  messages = []
  press = undefined
  picked = [stub.Uri.file(EXPORT)]
  keep = () => true
  rows = []
  stub.workspace.workspaceFolders = [
    { uri: stub.Uri.file("/repo"), name: "repo", index: 0 },
  ]
  const say = async (text: string) => {
    messages.push(text)
    return press
  }
  vi.spyOn(stub.window, "showInformationMessage").mockImplementation(
    say as never,
  )
  vi.spyOn(stub.window, "showErrorMessage").mockImplementation(say as never)
  vi.spyOn(stub.window, "showOpenDialog").mockImplementation(async () => picked)
  vi.spyOn(stub.window, "showQuickPick").mockImplementation(async items => {
    rows = items as Row[]
    return keep && rows.filter(keep)
  })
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

const put = (files: Record<string, string | object>) => {
  for (const [path, content] of Object.entries(files))
    stub.disk.set(
      path.startsWith("/") ? path : `/repo/${path}`,
      typeof content === "string" ? content : json(content),
    )
  stub.emit("onDidChangeWorkspaceFolders")
}
const exported = (tokens: object, name = "default") => ({
  ...tokens,
  $extensions: { "com.figma.modeName": name },
})
const run = () => stub.commands.executeCommand("tokenAtlas.readFigmaFiles")
/** A file's text now: the open document's, as an edit leaves it unsaved. */
const now = (path: string) =>
  stub.workspace.textDocuments
    .find(d => d.uri.path === `/repo/${path}`)
    ?.getText() ?? stub.disk.get(`/repo/${path}`)
const report = () => stub.outputs.get("Token Atlas: Figma")!

const TOKENS = {
  "one.json": { a: number(1), b: number(2) },
  "two.json": { c: number(3) },
}

describe("Bring Changes Back from Figma", () => {
  it("lists each change, and writes the ones left ticked", async () => {
    put({
      ...TOKENS,
      [`${EXPORT}/Mode 1.tokens.json`]: exported({
        a: number(10),
        b: number(20),
        c: number(30),
        d: number(4),
      }),
      [`${EXPORT}/readme.md`]: "not read",
    })
    keep = row => row.label !== "c"
    await run()
    expect(rows).toEqual([
      { label: "a", description: "1 → 10", detail: "one.json", picked: true },
      { label: "b", description: "2 → 20", detail: "one.json", picked: true },
      { label: "c", description: "3 → 30", detail: "two.json", picked: true },
    ])
    expect(now("one.json")).toBe(json({ a: number(10), b: number(20) }))
    expect(now("two.json")).toBe(json({ c: number(3) }))
    expect(messages).toEqual([
      "Changed 2 tokens in 1 file, as in Figma. Not brought back: 1, listed in the report.",
    ])
    expect(report()).toMatchObject({
      text: expect.stringContaining("d  no token file has it"),
      shown: false,
    })
  })

  it("says so when nothing changed, and shows the report when asked", async () => {
    put({
      "t.json": { a: number(1) },
      [`${EXPORT}/nested/x.json`]: exported({ a: number(1) }),
    })
    press = "Show Report"
    await run()
    expect(rows).toEqual([])
    expect(messages).toEqual(["No changes from Figma to write."])
    expect(report()).toEqual({
      text: "Nothing to bring back from Figma.\n",
      shown: true,
    })
  })

  it("writes nothing when a step is canceled or refused", async () => {
    put({
      "t.json": { a: number(1) },
      [`${EXPORT}/x.json`]: exported({ a: number(2) }),
    })
    picked = undefined
    await run()
    picked = [stub.Uri.file(EXPORT)]
    keep = undefined
    await run()
    keep = () => false
    await run()
    keep = () => true
    stub.applyEditRefuses.value = true
    await run()
    stub.applyEditRefuses.value = false
    expect(messages).toEqual([])
    expect(now("t.json")).toBe(json({ a: number(1) }))
  })

  it("compares with unsaved text, a byte order mark or not", async () => {
    put({
      "t.json": `\uFEFF${json({ a: number(1) })}`,
      "u.json": { b: number(1) },
      [`${EXPORT}.json`]: exported({ a: number(2), b: number(6) }),
    })
    stub.openDocument("/repo/t.json", json({ a: number(1) }))
    stub.openDocument("/repo/u.json", json({ b: number(5) }))
    picked = [stub.Uri.file(`${EXPORT}.json`)]
    await run()
    expect(rows.map(r => r.description)).toEqual(["1 → 2", "5 → 6"])
    expect(now("t.json")).toBe(json({ a: number(2) }))
    expect(messages).toEqual(["Changed 2 tokens in 2 files, as in Figma."])
  })

  it("writes through a resolver, and not to a package it names", async () => {
    put({
      "app.resolver.json": {
        version: "2025.10",
        resolutionOrder: [
          {
            type: "set",
            name: "s",
            sources: [
              { $ref: "node_modules/acme/t.json" },
              { $ref: "own.json" },
            ],
          },
        ],
      },
      "node_modules/acme/t.json": { acme: number(1) },
      "own.json": { a: number(1) },
      [`${EXPORT}/x.json`]: exported({ acme: number(2), a: number(2) }),
    })
    await run()
    expect(rows.map(r => r.label)).toEqual(["a"])
    expect(report().text).toContain(
      "acme  node_modules/acme/t.json is not edited from here",
    )
  })

  it("reads an export over the size a scan reads", async () => {
    put({ "t.json": { a: number(1) } })
    stub.disk.set(
      `${EXPORT}/x.json`,
      json(exported({ a: number(2) })) + " ".repeat(MAX_SCAN_BYTES),
    )
    await run()
    expect(rows.map(r => r.label)).toEqual(["a"])
  })

  it("says why an export cannot be used", async () => {
    put({ "t.json": { a: number(1) }, [`${EXPORT}/readme.md`]: "x" })
    await run()
    stub.disk.set(`${EXPORT}/x.json`, json({ a: number(1) }))
    await run()
    vi.spyOn(stub.workspace.fs, "readFile").mockRejectedValue(new Error("gone"))
    await run()
    expect(messages).toEqual([
      "There is no .json file in that folder.",
      `${EXPORT}/x.json is not a file Figma exported.`,
      `${EXPORT}/x.json cannot be read.`,
    ])
  })
})
