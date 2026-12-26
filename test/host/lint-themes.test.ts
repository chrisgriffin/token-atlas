/**
 * Contrast pairs in each context of a resolver (#170), as the Problems panel
 * gets them: the host hands lint the themes the hover shows.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("vscode", () => import("./vscode-stub"))

import * as stub from "./vscode-stub"
import { registerDiagnostics } from "../../src/host/diagnostics"
import {
  invalidateWorkspaceIndex,
  registerIndexInvalidation,
  setActiveSet,
} from "../../src/host/workspaceIndex"
import { themeResolver } from "../fixtures/resolvers"

let context: { subscriptions: Array<{ dispose(): unknown }> }
beforeEach(() => {
  stub.reset()
  context = { subscriptions: [] }
  setActiveSet([])
  stub.settings.global.pathCollisions = "off" // reads the disk on its own time
  registerIndexInvalidation(context as never)
  registerDiagnostics(context as never)
})
afterEach(() => {
  for (const s of context.subscriptions) s.dispose()
  setActiveSet([])
})

const color = (value: string) => ({ $type: "color", $value: value })
const [BLACK, GRAY, WHITE] = ["#000000", "#999999", "#ffffff"].map(color)

/** What lint says of `pairs` in `/ws/<name>`, among `files`. */
async function lint(
  name: string,
  files: Record<string, object>,
  pairs: Record<string, string>,
): Promise<string[]> {
  const config = {
    contrastPairs: Object.entries(pairs).map(([foreground, background]) => ({
      foreground,
      background,
    })),
  }
  for (const [file, content] of Object.entries({
    ...files,
    "token-atlas.lint.json": config,
  }))
    stub.disk.set(`/ws/${file}`, JSON.stringify(content))
  invalidateWorkspaceIndex()
  stub.emit("onDidChangeWorkspaceFolders", {}) // drops the last test's config
  const { doc } = stub.openDocument(`/ws/${name}`, JSON.stringify(files[name]))
  const found = () =>
    stub.collections.get("token-atlas")?.get(doc.uri.toString())
  await vi.waitFor(() => expect(found()).toBeDefined(), 5000)
  return found()!
    .filter(d => d.code === "token-atlas/contrast-insufficient")
    .map(d => d.message)
}

const THEMED = {
  "base.json": { ink: BLACK, link: color("{bg}") },
  "light.json": { bg: WHITE, text: BLACK },
  "dark.json": { bg: BLACK, text: BLACK },
  "ui.resolver.json": themeResolver(),
}

describe("contrast in a resolver's contexts (#170)", () => {
  const below = (pair: string, where: string) =>
    `${pair} has contrast 1:1 in ${where}, below WCAG AA (4.5:1).`

  it("names the context a pair fails in, from a set's file and from a mode's", async () => {
    // `ink` is written once and `bg` per theme, in files of their own.
    expect(await lint("base.json", THEMED, { ink: "bg" })).toEqual([
      below('"ink" on "bg"', "dark"),
    ])
    expect(await lint("light.json", THEMED, { text: "link" })).toEqual([
      below('"text" on "link"', "dark"),
    ])
  })

  it("checks a pair whose foreground is in a file no resolver lists", async () => {
    const files = { ...THEMED, "app.json": { label: color("{ink}") } }
    expect(await lint("app.json", files, { label: "bg" })).toEqual([
      below('"label" on "bg"', "dark"),
    ])
  })

  it("reads what an unlisted file references as each context has it", async () => {
    // The index takes `text` from dark.json, the first by name, so read once it
    // would be dark's white on light's white.
    const files = {
      ...THEMED,
      "dark.json": { bg: BLACK, text: WHITE },
      "app.json": { label: color("{text}") },
    }
    expect(await lint("app.json", files, { label: "bg" })).toEqual([])
  })

  it("reads an unlisted file's own tokens before a context's (invariant 4)", async () => {
    // dark.json has a `paper` too; app.json's `panel` means app.json's own.
    const files = {
      ...THEMED,
      "dark.json": { bg: BLACK, text: BLACK, paper: BLACK },
      "app.json": {
        label: color("{ink}"),
        panel: color("{paper}"),
        paper: WHITE,
      },
    }
    expect(await lint("app.json", files, { label: "panel" })).toEqual([])
  })

  it("checks a pair no resolver lists either side of, through its references", async () => {
    const files = {
      ...THEMED,
      "app.json": { label: color("{tint}"), panel: color("{bg}") },
      "tint.json": { tint: color("{text}") },
    }
    expect(await lint("app.json", files, { label: "panel" })).toEqual([
      below('"label" on "panel"', "dark"),
    ])
  })

  it("never mixes two resolvers' files into a theme neither has", async () => {
    const brand = (name: string) =>
      JSON.parse(
        JSON.stringify(themeResolver()).replace(
          /(light|dark)\.json/g,
          `${name}-$1.json`,
        ),
      )
    const files = {
      "base.json": { bg: color("{paper}") },
      "a-light.json": { text: BLACK, paper: WHITE },
      "a-dark.json": { text: WHITE, paper: BLACK },
      "a.resolver.json": brand("a"),
      "b-light.json": { paper: WHITE },
      "b-dark.json": { paper: BLACK },
      "b.resolver.json": brand("b"),
    }
    expect(await lint("a-light.json", files, { text: "bg" })).toEqual([])
  })

  it("keeps a theme's last whole JSON while its file is half typed", async () => {
    const pair = { ink: "bg" }
    const message = below('"ink" on "bg"', "dark")
    expect(await lint("base.json", THEMED, pair)).toEqual([message])
    const dark = stub.openDocument(
      "/ws/dark.json",
      stub.disk.get("/ws/dark.json")!,
    )
    dark.edit('{ "b')
    const key = stub.Uri.file("/ws/base.json").toString()
    const shown = stub.collections.get("token-atlas")!
    shown.delete(stub.Uri.file("/ws/base.json") as never)
    await vi.waitFor(() => expect(shown.get(key)).toBeDefined(), 5000)
    expect(shown.get(key)!.map(d => d.message)).toContain(message)
  })

  it("leaves a pair the contexts agree on as it was", async () => {
    const files = {
      ...THEMED,
      "base.json": { ink: GRAY, paper: WHITE },
    }
    expect(await lint("base.json", files, { ink: "paper" })).toEqual([
      '"ink" on "paper" has contrast 2.84:1, below WCAG AA (4.5:1).',
    ])
  })

  /** The dark theme's file, listed by the part of it that holds the theme. */
  const PARTIAL = {
    ...THEMED,
    "dark.json": { night: { bg: BLACK } },
    "ui.resolver.json": JSON.parse(
      JSON.stringify(themeResolver()).replace(
        '"dark.json"',
        '"dark.json#/night"',
      ),
    ),
  }

  it("finds a background the resolver takes from part of a file", async () => {
    expect(await lint("base.json", PARTIAL, { ink: "night.bg" })).toEqual([
      below('"ink" on "night.bg"', "dark"),
    ])
  })

  it("finds that background by the resolver's own name for it while its theme is active", async () => {
    const uri = "file:///ws/ui.resolver.json"
    setActiveSet([], false, { resolver: uri, input: { theme: "dark" } })
    expect(await lint("base.json", PARTIAL, { ink: "bg" })).toEqual([
      below('"ink" on "bg"', "dark"),
    ])
  })
})
