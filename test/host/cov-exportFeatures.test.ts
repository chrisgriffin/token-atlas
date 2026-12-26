/**
 * Token features in exported code (`src/host/exportFeatures.ts`): hover,
 * go-to-definition and completion on `--color-brand-primary`,
 * `$color-brand-primary`, `tokens.color.brand.primary`; and the `= value`
 * inlay hint after each `var(--token)` in a stylesheet.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("vscode", () => import("./vscode-stub"))

import * as stub from "./vscode-stub"
import { registerExportFeatures } from "../../src/host/exportFeatures"
import { invalidateWorkspaceIndex } from "../../src/host/workspaceIndex"

const TOKENS_PATH = "/ws/colors.tokens.json"
const TOKENS = JSON.stringify({
  color: {
    $type: "color",
    brand: { primary: { $value: "#0055ff" } },
    alias: { $value: "{color.brand.primary}" },
    dangling: { $value: "{nope}" },
  },
  space: { $type: "dimension", sm: { $value: { value: 4, unit: "px" } } },
  misc: { $value: 3 },
})

const live = { isCancellationRequested: false }
const cancelled = { isCancellationRequested: true }
/** Not cancelled when first asked, cancelled from then on. */
const cancelledLater = () => {
  let asked = 0
  return {
    get isCancellationRequested() {
      return asked++ > 0
    },
  }
}

type Provider = Record<string, (...args: unknown[]) => Promise<unknown>>
const provider = (kind: string) =>
  stub.providers.find(p => p.kind === kind)!.provider as Provider
const at = (text: string, needle: string, delta = 1) =>
  new stub.Position(0, text.indexOf(needle) + delta)

let subscriptions: Array<{ dispose(): unknown }>
beforeEach(() => {
  stub.reset()
  stub.disk.set(TOKENS_PATH, TOKENS)
  invalidateWorkspaceIndex()
  subscriptions = []
  registerExportFeatures({ subscriptions } as never)
})
afterEach(() => {
  for (const s of subscriptions) s.dispose()
})

describe("registration", () => {
  it("covers stylesheets, markup and JS/TS, with inlay hints where styles are", () => {
    expect(stub.providers.map(p => p.kind)).toEqual([
      "hover",
      "definition",
      "completion",
      "inlayHints",
    ])
    const styles = [
      ...["css", "scss", "sass", "less", "html", "vue", "svelte", "astro"].map(
        language => ({ language }),
      ),
      { pattern: "**/*.{vue,svelte,astro}" }, // with no extension for them
    ]
    expect(stub.providers[0].selector).toEqual([
      ...styles,
      { language: "javascript" },
      { language: "javascriptreact" },
      { language: "typescript" },
      { language: "typescriptreact" },
    ])
    expect(stub.providers[2].triggers).toEqual(["-", "$", "@", "."])
    expect(stub.providers[3].selector).toEqual(styles)
    expect(subscriptions).toHaveLength(7)
  })
})

describe("hover", () => {
  const text = "a { color: var(--color-brand-primary); }"

  it("shows the token card for a name that is a token", async () => {
    const doc = stub.codeDocument(text, "css")
    const hover = (await provider("hover").provideHover(
      doc,
      at(text, "--color"),
      live,
    )) as stub.Hover
    expect(hover).toBeInstanceOf(stub.Hover)
    expect(hover.range).toEqual(
      new stub.Range(
        new stub.Position(0, text.indexOf("--color")),
        new stub.Position(0, text.indexOf(");")),
      ),
    )
    expect(hover.contents[0].value).toContain("color.brand.primary")
    expect(hover.contents[0].value).toContain("colors.tokens.json")
  })

  it("is quiet off a word, on a non-variable, on a miss and when cancelled", async () => {
    const hover = provider("hover").provideHover
    const doc = stub.codeDocument(text, "css")
    expect(await hover(doc, at(text, " {", 1), live)).toBeUndefined()
    expect(await hover(doc, at(text, "color:"), live)).toBeUndefined()
    const miss = "x: var(--nothing-here)"
    expect(
      await hover(stub.codeDocument(miss, "css"), at(miss, "--nothing"), live),
    ).toBeUndefined()
    expect(await hover(doc, at(text, "--color"), cancelled)).toBeUndefined()
    // Cancelled once the token is found, before the card is built.
    expect(
      await hover(doc, at(text, "--color"), cancelledLater()),
    ).toBeUndefined()
  })

  it("is quiet when the workspace has no tokens", async () => {
    stub.disk.clear()
    invalidateWorkspaceIndex()
    expect(
      await provider("hover").provideHover(
        stub.codeDocument(text, "css"),
        at(text, "--color"),
        live,
      ),
    ).toBeUndefined()
  })

  it("names a Less variable by the @ before it", async () => {
    const less = "a { color: @color-brand-primary; }"
    const hover = await provider("hover").provideHover(
      stub.codeDocument(less, "less", "/ws/app.less"),
      at(less, "color-brand"),
      live,
    )
    expect(hover).toBeInstanceOf(stub.Hover)
  })
})

describe("go to definition", () => {
  it("lands on the token's key in its file", async () => {
    const text = "const c = tokens.color.brand.primary"
    const location = (await provider("definition").provideDefinition(
      stub.codeDocument(text, "typescript", "/ws/app.ts"),
      at(text, "tokens"),
      live,
    )) as stub.Location
    expect(location.uri.path).toBe(TOKENS_PATH)
    expect(location.range.start).toEqual(
      new stub.Position(0, TOKENS.indexOf('"primary"')),
    )
  })

  it("finds nothing on a name that is no token", async () => {
    const text = "const c = somethingElse"
    expect(
      await provider("definition").provideDefinition(
        stub.codeDocument(text, "typescript", "/ws/app.ts"),
        at(text, "something"),
        live,
      ),
    ).toBeUndefined()
  })
})

describe("completion", () => {
  type Item = stub.CompletionItem & {
    label: { label: string; description: string }
  }
  const complete = (text: string, languageId: string, cancel: unknown = live) =>
    provider("completion").provideCompletionItems(
      stub.codeDocument(text, languageId),
      new stub.Position(0, text.length),
      cancel,
    ) as Promise<Item[] | undefined>

  it("offers every token in the file's own spelling after --", async () => {
    const text = "a { color: var(--ds-space-sm); background: var(--"
    const items = (await complete(text, "css"))!
    const primary = items.find(
      i => i.label.description === "color · color.brand.primary",
    )!
    expect(primary.label.label).toBe("--ds-color-brand-primary")
    expect(primary.kind).toBe(stub.CompletionItemKind.Color)
    expect(primary.documentation).toBe("#0055ff")
    expect(primary.insertText).toBe("--ds-color-brand-primary")
    expect(primary.filterText).toBe("--ds-color-brand-primary")
    expect(primary.range).toEqual(
      new stub.Range(0, text.length - 2, 0, text.length),
    )
    // An alias offers the value it resolves to.
    const alias = items.find(i => i.label.label === "--ds-color-alias")!
    expect(alias.documentation).toBe("#0055ff")
    const space = items.find(i => i.label.label === "--ds-space-sm")!
    expect(space.kind).toBe(stub.CompletionItemKind.Variable)
    expect(space.documentation).toBeUndefined()
    expect(space.detail).toBe("4px")
    // No type: the description is the path alone.
    const misc = items.find(i => i.label.label === "--ds-misc")!
    expect(misc.label.description).toBe("misc")
  })

  it("offers the paths under a group in JS/TS", async () => {
    const items = (await complete(
      "const c = tokens.color.brand.",
      "typescript",
    ))!
    expect(items.map(i => i.label.label)).toEqual(["primary"])
  })

  it("offers nothing outside a name, when cancelled or with no tokens", async () => {
    expect(await complete("a { color: red", "css")).toBeUndefined()
    expect(await complete("a { color: --", "css", cancelled)).toBeUndefined()
    stub.disk.clear()
    invalidateWorkspaceIndex()
    expect(await complete("a { color: --", "css")).toBeUndefined()
  })
})

describe("inlay hints", () => {
  type Hints = {
    provideInlayHints(
      doc: unknown,
      range: stub.Range,
      cancel: unknown,
    ): Promise<stub.InlayHint[]>
    resolveInlayHint(hint: stub.InlayHint): Promise<stub.InlayHint>
    onDidChangeInlayHints(listener: () => void): unknown
  }
  const hints = () => provider("inlayHints") as unknown as Hints
  const everywhere = new stub.Range(
    new stub.Position(0, 0),
    new stub.Position(0, 1000),
  )
  const TEXT =
    "a { color: var(--color-brand-primary); b: var(--color-alias); c: var(--color-dangling); d: var(--unknown); e: var(--misc) }"

  it("shows the value each var(--token) resolves to, with the card on demand", async () => {
    const list = await hints().provideInlayHints(
      stub.codeDocument(TEXT, "css"),
      everywhere,
      live,
    )
    // An untyped token's value as it is; a dangling alias or no token, nothing.
    expect(list.map(h => h.label)).toEqual(["= #0055ff", "= #0055ff", "= 3"])
    expect(list[0].position).toEqual(
      new stub.Position(0, TEXT.indexOf(");") + 1),
    )
    expect(list[0].paddingLeft).toBe(true)
    expect(list[0].tooltip).toBeUndefined()
    const resolved = await hints().resolveInlayHint(list[0])
    expect((resolved.tooltip as stub.MarkdownString).value).toContain(
      "color.brand.primary",
    )
    // A hint this provider did not make is handed back untouched.
    const foreign = new stub.InlayHint(new stub.Position(0, 0), "x")
    expect((await hints().resolveInlayHint(foreign)).tooltip).toBeUndefined()
  })

  it("only within the range asked for", async () => {
    const first = new stub.Range(
      new stub.Position(0, 0),
      new stub.Position(0, TEXT.indexOf("b:")),
    )
    const list = await hints().provideInlayHints(
      stub.codeDocument(TEXT, "css"),
      first,
      live,
    )
    expect(list).toHaveLength(1)
  })

  it("none when switched off, without a var(), with no tokens or cancelled", async () => {
    const doc = stub.codeDocument(TEXT, "css")
    stub.settings.global.inlayHints = false
    expect(await hints().provideInlayHints(doc, everywhere, live)).toEqual([])
    stub.settings.global.inlayHints = true
    expect(
      await hints().provideInlayHints(
        stub.codeDocument("a{}", "css"),
        everywhere,
        live,
      ),
    ).toEqual([])
    expect(await hints().provideInlayHints(doc, everywhere, cancelled)).toEqual(
      [],
    )
    stub.disk.clear()
    invalidateWorkspaceIndex()
    expect(await hints().provideInlayHints(doc, everywhere, live)).toEqual([])
  })

  it("refreshes when the index or a tokenAtlas setting changes", () => {
    const fired = vi.fn()
    hints().onDidChangeInlayHints(fired)
    invalidateWorkspaceIndex()
    expect(fired).toHaveBeenCalledTimes(1)
    stub.emit("onDidChangeConfiguration", {
      affectsConfiguration: (s: string) => s === "editor",
    })
    expect(fired).toHaveBeenCalledTimes(1)
    stub.emit("onDidChangeConfiguration", {
      affectsConfiguration: (s: string) => s === "tokenAtlas",
    })
    expect(fired).toHaveBeenCalledTimes(2)
  })
})
