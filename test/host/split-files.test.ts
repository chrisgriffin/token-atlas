/**
 * A token set split across files, semantics aliasing primitives in another one
 * (#150), over the 09-inline-modes set on the stand-in disk: what a
 * stylesheet's swatches, inlay hints, completion and hardcoded-value check
 * make of a semantic token.
 */
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("vscode", () => import("./vscode-stub"))

import * as stub from "./vscode-stub"
import {
  codeSwatches,
  registerCodeColorSwatches,
} from "../../src/host/codeColorSwatches"
import { registerCodeUsageInvalidation } from "../../src/host/codeUsages"
import { registerExportFeatures } from "../../src/host/exportFeatures"
import { registerHardcodedValues } from "../../src/host/hardcodedValues"
import {
  buildWorkspaceIndex,
  invalidateWorkspaceIndex,
  registerIndexInvalidation,
  setActiveSet,
} from "../../src/host/workspaceIndex"

const SET = join(__dirname, "../fixtures/architectures/09-inline-modes")
const FILES = [
  "primitives/color.json",
  "primitives/shape.json",
  "semantics/color.json",
  "semantics/shape.json",
]
const CSS = "/ws/badge.css"
const USE =
  ".badge { color: var(--ads-color-fg-default); border-radius: var(--ads-radius-control); }"

const live = { isCancellationRequested: false }
type Fn = (...args: unknown[]) => Promise<unknown>
const provider = (kind: string) =>
  stub.providers.find(p => p.kind === kind)!.provider as Record<string, Fn>

let context: { subscriptions: Array<{ dispose(): unknown }> }
beforeEach(() => {
  stub.reset()
  for (const file of FILES)
    stub.disk.set(`/ws/${file}`, readFileSync(join(SET, file), "utf8"))
  context = { subscriptions: [] }
  setActiveSet([])
  registerIndexInvalidation(context as never)
  registerCodeUsageInvalidation(context as never)
  invalidateWorkspaceIndex()
  stub.emit("onDidChangeWorkspaceFolders") // forget an earlier test's code files
})
afterEach(() => {
  for (const s of context.subscriptions) s.dispose()
  setActiveSet([])
})

const resolved = async (key: string) =>
  (await buildWorkspaceIndex()).get(key)?.token.resolvedValue

describe("the index over split files (#150)", () => {
  it("resolves an alias into another file, whichever is scanned first", async () => {
    expect(await resolved("color.fg.default")).toMatchObject({ hex: "#171717" })
    // Two hops: page → canvas in its own file → white in the other.
    expect(await resolved("color.bg.page")).toMatchObject({ hex: "#ffffff" })
    expect((await buildWorkspaceIndex()).get("radius.control")!.token).toEqual(
      expect.objectContaining({
        resolvedValue: { value: 6, unit: "px" },
        resolvedType: "dimension",
      }),
    )
  })

  it("keeps a file's own token ahead of another file's (invariant 4)", async () => {
    const brand = (value: number) =>
      JSON.stringify({
        base: { $type: "number", $value: value },
        [`use${value}`]: { $value: "{base}" },
      })
    stub.disk.set("/ws/brand-a.json", brand(1))
    stub.disk.set("/ws/brand-b.json", brand(2))
    invalidateWorkspaceIndex()
    expect(await resolved("base")).toBe(1)
    expect(await resolved("use1")).toBe(1)
    expect(await resolved("use2")).toBe(2)
  })

  it("resolves a later hop in the file of the token it reached", async () => {
    stub.disk.set("/ws/brand-a.json", '{"base":{"$type":"number","$value":1}}')
    stub.disk.set(
      "/ws/brand-b.json",
      '{"base":{"$type":"number","$value":2},"use2":{"$value":"{base}"}}',
    )
    stub.disk.set(
      "/ws/c.json",
      '{"link":{"$value":"{use2}"},"deep":{"$type":"shadow","$value":{"blur":"{use2}"}}}',
    )
    invalidateWorkspaceIndex()
    expect(await resolved("use2")).toBe(2)
    expect(await resolved("link")).toBe(2)
    expect(await resolved("deep")).toEqual({ blur: 2 })
  })

  it("leaves a cycle across files unresolved", async () => {
    stub.disk.set("/ws/x.json", '{"k":{"$value":"{j}"}}')
    stub.disk.set("/ws/y.json", '{"j":{"$value":"{k}"}}')
    invalidateWorkspaceIndex()
    expect(await resolved("k")).toBeUndefined()
    expect(await resolved("j")).toBeUndefined()
  })

  it("resolves tokens a group inherits through $extends", async () => {
    stub.disk.set(
      "/ws/tokens.json",
      JSON.stringify({
        base: {
          c: { $type: "number", $value: 7 },
          d: { $value: "{base.c}" },
        },
        alt: { $extends: "{base}" },
      }),
    )
    stub.disk.set(
      "/ws/other.json",
      '{"far":{"$extends":"{base}"},"alt":{"$extends":"{base}"},"own":{"$type":"number","$value":0}}',
    )
    invalidateWorkspaceIndex()
    const ws = await buildWorkspaceIndex()
    expect(
      Object.fromEntries(
        ["alt.c", "alt.d", "far.c", "far.d"].map(k => [
          k,
          ws.get(k)?.token.resolvedValue,
        ]),
      ),
    ).toEqual({ "alt.c": 7, "alt.d": 7, "far.c": 7, "far.d": 7 })
  })

  it("follows the active resolver, whose later source overrides an earlier one", async () => {
    const base = "/ws/base.json"
    const dark = "/ws/dark.json"
    stub.disk.set(
      base,
      '{"ink":{"$type":"number","$value":1},"text":{"$value":"{ink}"}}',
    )
    stub.disk.set(dark, '{"ink":{"$type":"number","$value":9}}')
    invalidateWorkspaceIndex()
    const uri = (path: string) => stub.Uri.file(path).toString()
    expect(await resolved("text")).toBe(1)
    setActiveSet([uri(dark), uri(base)], true)
    expect(await resolved("text")).toBe(9)
  })
})

describe("a stylesheet using semantic tokens (#150)", () => {
  it("draws the swatch", async () => {
    const { doc } = stub.openDocument(CSS, USE, "css")
    stub.window.visibleTextEditors.push({
      document: doc,
      setDecorations: vi.fn(),
    })
    registerCodeColorSwatches(context as never)
    await vi.waitFor(() =>
      expect(codeSwatches(doc.uri as never).map(s => s.color)).toEqual([
        "#171717",
      ]),
    )
  })

  it("hints each value, and shows it in completion", async () => {
    registerExportFeatures(context as never)
    const { doc } = stub.openDocument(CSS, USE, "css")
    const hints = (await provider("inlayHints").provideInlayHints(
      doc,
      new stub.Range(new stub.Position(0, 0), new stub.Position(0, USE.length)),
      live,
    )) as Array<{ label: string }>
    expect(hints.map(h => h.label)).toEqual(["= #171717", "= 6px"])

    const line = { text: `${USE} .x { color: var(--` }
    const items = (await provider("completion").provideCompletionItems(
      Object.assign(Object.create(doc) as object, { lineAt: () => line }),
      new stub.Position(0, line.text.length),
      live,
    )) as stub.CompletionItem[]
    const fg = items.find(i => i.insertText === "--ads-color-fg-default")!
    expect(fg.detail).toBe("#171717")
    expect(fg.kind).toBe(stub.CompletionItemKind.Color)
  })
})

describe("hardcoded values over split files (#150)", () => {
  const LITERALS = ".x { color: #171717; background: #0a0a0a; margin: 6px; }"
  const messages = (path: string) =>
    stub.collections
      .get("token-atlas-hardcoded")!
      .get(stub.Uri.file(path).toString())
      ?.map(d => d.message)

  const check = () => {
    stub.settings.global.hardcodedValues = "warning"
    registerHardcodedValues(context as never)
    return stub.openDocument("/ws/x.css", LITERALS, "css")
  }

  it("offers the semantic token, and no primitive the project never names", async () => {
    stub.disk.set(CSS, USE)
    // A script that names a primitive's path does not make it a variable.
    stub.disk.set("/ws/build.js", 'inline("color.neutral.950")')
    check()
    await vi.waitFor(() =>
      expect(messages("/ws/x.css")).toEqual([
        "#171717 matches token color.fg.default",
        "6px matches token radius.control",
      ]),
    )
  })

  it("offers a primitive once a stylesheet names one of its tier", async () => {
    stub.disk.set(CSS, USE)
    stub.disk.set("/ws/x.css", LITERALS)
    const { doc, edit } = check()
    await vi.waitFor(() => expect(messages("/ws/x.css")).toHaveLength(2))
    edit(`${LITERALS} :root { --ads-color-white: #fff; }`)
    await vi.waitFor(() =>
      expect(messages(doc.uri.path)).toEqual([
        "#171717 matches 2 tokens: color.fg.default, color.neutral.900",
        "#0a0a0a matches token color.neutral.950",
        "6px matches token radius.control",
      ]),
    )
  })

  it("refreshes another open stylesheet when a usage changes elsewhere", async () => {
    stub.disk.set(CSS, USE)
    check()
    await vi.waitFor(() => expect(messages("/ws/x.css")).toHaveLength(2))
    const { edit } = stub.openDocument(CSS, USE, "css")
    edit(`${USE} :root { --ads-color-white: #fff; }`)
    await vi.waitFor(() =>
      expect(messages("/ws/x.css")).toEqual([
        "#171717 matches 2 tokens: color.fg.default, color.neutral.900",
        "#0a0a0a matches token color.neutral.950",
        "6px matches token radius.control",
      ]),
    )
    edit(USE)
    await vi.waitFor(() => expect(messages("/ws/x.css")).toHaveLength(2))
  })

  it("offers every match while no stylesheet names a token", async () => {
    check()
    await vi.waitFor(() =>
      expect(messages("/ws/x.css")).toEqual([
        "#171717 matches 2 tokens: color.fg.default, color.neutral.900",
        "#0a0a0a matches token color.neutral.950",
        "6px matches 2 tokens: radius.control, radius.md",
      ]),
    )
  })
})
