/**
 * Every theme's value in the hover card (#155), for each way a project writes
 * its themes: modes inside the token, a resolver's contexts, or a file each.
 */
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("vscode", () => import("./vscode-stub"))

import * as stub from "./vscode-stub"
import { registerExportFeatures } from "../../src/host/exportFeatures"
import { registerLanguageFeatures } from "../../src/host/languageFeatures"
import {
  invalidateWorkspaceIndex,
  registerIndexInvalidation,
  setActiveSet,
} from "../../src/host/workspaceIndex"
import { themeResolver } from "../fixtures/resolvers"

const SETS = join(__dirname, "../fixtures/architectures")
const live = { isCancellationRequested: false }

let context: { subscriptions: Array<{ dispose(): unknown }> }
beforeEach(() => {
  stub.reset()
  context = { subscriptions: [] }
  setActiveSet([])
  registerIndexInvalidation(context as never)
  registerLanguageFeatures(context as never)
  registerExportFeatures(context as never)
})
afterEach(() => {
  for (const s of context.subscriptions) s.dispose()
  setActiveSet([])
})

/** Put `files`, by name, on the stand-in disk. */
const workspace = (files: Record<string, string | object>) => {
  for (const [name, content] of Object.entries(files))
    stub.disk.set(
      `/ws/${name}`,
      typeof content === "string" ? content : JSON.stringify(content),
    )
  invalidateWorkspaceIndex()
}
const fixture = (set: string, ...names: string[]) =>
  workspace(
    Object.fromEntries(
      names.map(n => [n, readFileSync(join(SETS, set, n), "utf8")]),
    ),
  )

/** The card over `at` in `/ws/<name>`: its theme rows, `name: reference → value`. */
const themesAt = async (name: string, at: string, text?: string) => {
  const language = name.endsWith(".css") ? "css" : "json"
  const source = text ?? stub.disk.get(`/ws/${name}`)!
  const doc =
    language === "css"
      ? stub.codeDocument(source, language, `/ws/${name}`)
      : stub.openDocument(`/ws/${name}`, source, language).doc
  const index = stub.providers.filter(p => p.kind === "hover")
  const provider = index[language === "css" ? 1 : 0].provider as {
    provideHover(...args: unknown[]): Promise<stub.Hover | undefined>
  }
  const hover = await provider.provideHover(
    doc,
    doc.positionAt(source.indexOf(at) + 2),
    live,
  )
  const card = (hover!.contents[0] as unknown as { value: string }).value
  // Each group is a table, titled when there are several; the value's own
  // table of notations is not one.
  return [
    ...card.matchAll(
      /(?:(?<=\n\n)<span[^>]*>([^<]*)<\/span>\n\n)?(<table>(?!<tr><td><span[^>]*>HEX)(?:(?!<\/table>).)*<\/table>)/g,
    ),
  ].flatMap(([, title, table]) => [
    ...(title ? [title] : []),
    ...[...table.matchAll(/<tr>(.*?)<\/tr>/g)].map(([, row]) =>
      row
        .replace(/<\/td><td>/, ": ")
        .replace(/<[^>]*>|&nbsp;/g, "")
        .replace(/\\(.)/g, "$1"),
    ),
  ])
}

/** Completion at `at` in `/ws/<name>`: each item's insert text and value. */
const completionsAt = async (name: string, at: string) => {
  const { doc } = stub.openDocument(
    `/ws/${name}`,
    stub.disk.get(`/ws/${name}`)!,
  )
  const { provider } = stub.providers.find(p => p.kind === "completion")!
  const items = await (
    provider as {
      provideCompletionItems(...a: unknown[]): Promise<stub.CompletionItem[]>
    }
  ).provideCompletionItems(
    doc,
    doc.positionAt(doc.getText().indexOf(at) + 2),
    live,
  )
  return items.map(i => [i.insertText, i.detail])
}

const color = (hex: string) => ({ $type: "color", $value: hex })
const RESOLVER = {
  ...themeResolver("base.json", {
    density: {
      contexts: {
        cozy: [],
        compact: [{ $ref: "#/$defs/compact" }],
      },
    },
  }),
  $defs: { compact: { gap: { $type: "number", $value: 4 } } },
}
const THEMED = {
  "base.json": {
    gray: color("#777777"),
    gap: { $type: "number", $value: 8 },
    link: { $type: "color", $value: "{bg}" },
  },
  "light.json": { bg: color("#ffffff") },
  "dark.json": { bg: { $type: "color", $value: "{gray}" } },
  "ui.resolver.json": RESOLVER,
}

describe("themes in the hover (#155)", () => {
  it("lists the modes a token writes, and those it reaches in another file", async () => {
    fixture("09-inline-modes", "primitives/color.json", "semantics/color.json")
    expect(await themesAt("semantics/color.json", '"canvas"')).toEqual([
      "light: {color.white} → #ffffff",
      "dark: {color.neutral.950} → #0a0a0a",
    ])
    expect(
      await themesAt("a.css", "--color-bg-page", ".a { --color-bg-page: 1 }"),
    ).toEqual([
      "light: {color.bg.canvas} → #ffffff",
      "dark: {color.bg.canvas} → #0a0a0a",
    ])
  })

  it("lists a resolver's contexts, one group per modifier that changes the token", async () => {
    workspace(THEMED)
    expect(await themesAt("light.json", '"bg"')).toEqual([
      "light: #ffffff",
      "dark: {gray} → #777777",
    ])
    // A set's token, through a reference; and one the other modifier changes.
    expect(await themesAt("base.json", '"link"')).toEqual([
      "light: {bg} → #ffffff",
      "dark: {bg} → #777777",
    ])
    expect(await themesAt("base.json", '"gap"')).toEqual([
      "cozy: 8",
      "compact: 4",
    ])
    expect(await themesAt("base.json", '"gray"')).toEqual([])
  })

  it("takes the other modifiers from the active resolution", async () => {
    const sized = structuredClone(THEMED)
    Object.assign(sized["ui.resolver.json"].$defs.compact, {
      gray: color("#999999"),
    })
    workspace(sized)
    const uri = "file:///ws/ui.resolver.json"
    setActiveSet([], false, { resolver: uri, input: { density: "compact" } })
    expect(await themesAt("dark.json", '"bg"')).toContain(
      "dark: {gray} → #999999",
    )
  })

  it("follows a reference into an installed package, whose tokens keep their own", async () => {
    const link = (to: string) => ({ $type: "color", $value: `{${to}}` })
    stub.workspace.workspaceFolders = [
      { uri: stub.Uri.file("/ws"), name: "ws", index: 0 },
    ]
    stub.settings.global.packages = ["acme"]
    workspace({
      ...THEMED,
      "node_modules/acme/tokens.json": {
        acme: { ink: color("#101010"), text: link("acme.ink") },
        lost: link("nowhere"),
        kit: { edge: color("#abcdef") },
      },
      "base.json": { acme: { ink: color("#ff0000") }, gone: link("lost") },
      "light.json": { bg: link("acme.text"), card: { $extends: "{kit}" } },
      "dark.json": { bg: link("acme.ink"), card: { edge: color("#000000") } },
    })
    expect(await themesAt("light.json", '"bg"')).toEqual([
      "light: {acme.text} → #101010",
      "dark: {acme.ink} → #ff0000",
    ])
    expect(
      await themesAt("a.css", "--card-edge", "a { color: var(--card-edge) }"),
    ).toEqual(["light: #abcdef", "dark: #000000"])
    stub.workspace.workspaceFolders = []
  })

  it("reads a package's file that a resolver lists itself", async () => {
    stub.workspace.workspaceFolders = [
      { uri: stub.Uri.file("/ws"), name: "ws", index: 0 },
    ]
    stub.settings.global.packages = ["acme"]
    const listing = structuredClone(RESOLVER)
    listing.sets.base.sources[0].$ref = "node_modules/acme/tokens.json"
    workspace({
      ...THEMED,
      "ui.resolver.json": listing,
      "node_modules/acme/tokens.json": { gray: color("#454545") },
    })
    expect(await themesAt("dark.json", '"bg"')).toEqual([
      "light: #ffffff",
      "dark: {gray} → #454545",
    ])
    stub.workspace.workspaceFolders = []
  })

  it("says which resolver when two change the token, and skips one that does not list its file", async () => {
    workspace({
      ...THEMED,
      "web.resolver.json": RESOLVER,
      "broken.resolver.json": '{ "resolutionOrder": 1 }',
      "app/other.json": { bg: color("#123456") },
    })
    const titles = (await themesAt("light.json", '"bg"')).filter(
      r => !r.includes(": "),
    )
    expect(titles).toEqual([
      "theme, ui.resolver.json",
      "theme, web.resolver.json",
    ])
    expect(await themesAt("app/other.json", '"bg"')).not.toContain("theme")
  })

  it("shows in completion the value the hover and the hint give the same reference", async () => {
    const link = (to: string) => ({ $type: "color", $value: `{${to}}` })
    workspace({
      "a.json": { base: color("#aa0000"), link: link("base") },
      "b.json": { base: color("#0000bb"), mine: link("link") },
    })
    expect(await completionsAt("b.json", "{link")).toEqual([
      ["{base}", "#0000bb"],
      ["{link}", "#0000bb"],
    ])
  })

  it("shows in completion a disabled set's path as the hover does, from the file that is on", async () => {
    workspace({
      "a.json": { core: { x: color("#aa0000") } },
      "b.json": {
        core: { x: color("#0000bb") },
        brand: { mine: { $type: "color", $value: "{core.x}" } },
      },
    })
    setActiveSet(["file:///ws/a.json", "file:///ws/b.json#brand"])
    expect(await completionsAt("b.json", "{core.x")).toContainEqual([
      "{core.x}",
      "#aa0000",
    ])
  })

  it("lists the contexts of a resolver that takes the file by pointer", async () => {
    workspace({
      "brand.tokens.json": { brand: { color: { bg: color("#ffffff") } } },
      "dark.json": { color: { bg: color("#000000") } },
      "ui.resolver.json": {
        version: "2025.10",
        modifiers: {
          theme: {
            contexts: {
              light: [{ $ref: "brand.tokens.json#/brand" }],
              dark: [
                { $ref: "brand.tokens.json#/brand" },
                { $ref: "dark.json" },
              ],
            },
          },
        },
        resolutionOrder: [{ $ref: "#/modifiers/theme" }],
      },
    })
    expect(await themesAt("brand.tokens.json", '"bg"')).toEqual([
      "light: #ffffff",
      "dark: #000000",
    ])
  })

  it("lists each file that defines the path when no resolver lists it", async () => {
    fixture(
      "04-theming",
      "primitives.tokens.json",
      "light.tokens.json",
      "dark.tokens.json",
    )
    const files = await themesAt("light.tokens.json", '"background"')
    expect(files).toHaveLength(2)
    expect(files[0]).toMatch(/^dark\.tokens\.json: \{.*\} → #/)
    expect(files[1]).toMatch(/^light\.tokens\.json: \{.*\} → #/)
  })

  it("leaves out a file the active set switches off, and a document outside the index", async () => {
    workspace({
      "a.json": { bg: color("#111111") },
      "b.json": { bg: color("#222222") },
    })
    setActiveSet(["file:///ws/a.json"])
    expect(await themesAt("a.json", '"bg"')).toEqual([])
    setActiveSet([])
    expect(await themesAt("a.json", '"bg"')).toHaveLength(2)
    const text = JSON.stringify({ bg: color("#333333") })
    const { doc } = stub.openDocument("/elsewhere/a.json", text)
    const hover = await (
      stub.providers.find(p => p.kind === "hover")!.provider as {
        provideHover(...args: unknown[]): Promise<stub.Hover>
      }
    ).provideHover(doc, doc.positionAt(3), live)
    expect(JSON.stringify(hover)).not.toContain("a.json")
  })
})
