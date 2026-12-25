/**
 * Exported names in component and HTML files (#161), through each code feature
 * the host registers. The files open with no language of their own, as VS Code
 * opens a `.vue` file before an extension for it is installed.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("vscode", () => import("./vscode-stub"))

import * as stub from "./vscode-stub"
import {
  codeSwatches,
  registerCodeColorSwatches,
} from "../../src/host/codeColorSwatches"
import {
  codeUsages,
  registerCodeUsageInvalidation,
} from "../../src/host/codeUsages"
import {
  codeLanguage,
  registerExportFeatures,
  styleLanguage,
} from "../../src/host/exportFeatures"
import { registerHardcodedValues } from "../../src/host/hardcodedValues"
import { registerRename } from "../../src/host/rename"
import {
  registerIndexInvalidation,
  setActiveSet,
} from "../../src/host/workspaceIndex"

const TOKENS = JSON.stringify({
  color: { brand: { $type: "color", $value: "#0055ff" } },
})
const VUE = `<script setup>
import { colorBrand } from "./tokens"
</script>
<template>
  <p style="color: var(--color-brand)" :class="colorBrand">color.brand</p>
</template>
<style lang="scss">
.a { color: $color-brand; border-color: #0055ff; }
</style>
<style>
.b { color: #0055ff; }
</style>
`

const live = { isCancellationRequested: false }
type Fn = (...args: unknown[]) => Promise<unknown>
const provider = (kind: string) =>
  stub.providers.find(p => p.kind === kind)!.provider as Record<string, Fn>

let context: { subscriptions: Array<{ dispose(): unknown }> }
beforeEach(() => {
  stub.reset()
  stub.disk.set("/ws/tokens.json", TOKENS)
  stub.disk.set("/ws/App.vue", VUE)
  context = { subscriptions: [] }
  setActiveSet([])
  registerIndexInvalidation(context as never)
  registerCodeUsageInvalidation(context as never)
  registerExportFeatures(context as never)
  stub.emit("onDidChangeWorkspaceFolders")
})
afterEach(() => {
  for (const s of context.subscriptions) s.dispose()
  vi.restoreAllMocks()
})

const doc = (text = VUE, path = "/ws/App.vue", languageId = "plaintext") =>
  stub.codeDocument(text, languageId, path)
const at = (text: string, needle: string) =>
  doc(text).positionAt(text.indexOf(needle) + needle.length)

describe("the language of a document", () => {
  it.each([
    ["/ws/a.vue", "plaintext", "vue", "vue"],
    ["/ws/a.svelte", "plaintext", "svelte", "svelte"],
    ["/ws/a.astro", "astro", "astro", "astro"],
    ["/ws/a.html", "html", "html", "html"],
    ["/ws/a.css", "css", "css", "css"],
    ["/ws/a.ts", "typescript", "typescript", undefined],
    ["/ws/a.txt", "plaintext", undefined, undefined],
  ])("%s as %s", (path, languageId, code, style) => {
    const document = doc("", path, languageId) as never
    expect(codeLanguage(document)).toBe(code)
    expect(styleLanguage(document)).toBe(style)
  })
})

describe("in a component file", () => {
  it.each([["--color-bra"], [':class="colorBra'], ["$color-bra"]])(
    "a hover and go to definition at %j find the token",
    async needle => {
      const position = at(VUE, needle)
      expect(
        await provider("hover").provideHover(doc(), position, live),
      ).toBeDefined()
      const target = await provider("definition").provideDefinition(
        doc(),
        position,
        live,
      )
      expect((target as { uri: stub.Uri }).uri.path).toBe("/ws/tokens.json")
    },
  )

  it("text that reads like a token, and data, are neither", async () => {
    const hover = (text: string, needle: string) =>
      provider("hover").provideHover(doc(text), at(text, needle), live)
    expect(await hover(VUE, ">color.bra")).toBeUndefined()
    const data = '<script type="application/json">"--color-brand"</script>'
    expect(await hover(data, "--color-bra")).toBeUndefined()
    expect(
      await provider("completion").provideCompletionItems(
        doc(data),
        at(data, '"--'),
        live,
      ),
    ).toBeUndefined()
  })

  it.each([
    ['style="color: var(--', "--color-brand"],
    [".a { color: $", "$color-brand"],
    ["<script>\nconst a = tokens.color.", "brand"],
  ])("completion after %j is spelled for its part", async (typed, insert) => {
    const open = typed.startsWith(".a") ? '<style lang="scss">' : "<p "
    const text = typed.startsWith("<script") ? typed : open + typed
    const items = (await provider("completion").provideCompletionItems(
      doc(text),
      doc(text).positionAt(text.length),
      live,
    )) as Array<{ insertText: string }>
    expect(items.map(i => i.insertText)).toEqual([insert])
  })

  it("var() has its value beside it", async () => {
    const hints = (await provider("inlayHints").provideInlayHints(
      doc(),
      new stub.Range(new stub.Position(0, 0), new stub.Position(99, 0)),
      live,
    )) as Array<{ position: stub.Position; label: string }>
    expect(hints.map(h => [h.position.line, h.label])).toEqual([
      [4, "= #0055ff"],
    ])
  })

  it("each use has a swatch", async () => {
    const document = doc()
    stub.window.visibleTextEditors = [
      { document, setDecorations: () => {} },
    ] as never
    registerCodeColorSwatches(context as never)
    await vi.waitFor(() =>
      expect(
        codeSwatches(document.uri as never).map(s => s.range.start.line),
      ).toEqual([1, 4, 4, 7]),
    )
  })

  it("references and rename reach every use", async () => {
    const usages = (await codeUsages(["color.brand"])).get("color.brand")!
    expect(usages.map(u => [u.location.range.start.line, u.variable])).toEqual([
      [4, true],
      [1, undefined],
      [4, undefined],
      [7, true],
    ])
    registerRename(context as never)
    const open = stub.workspace.openTextDocument
    vi.spyOn(stub.workspace, "openTextDocument").mockImplementation(uri =>
      uri.path === "/ws/App.vue"
        ? (Promise.resolve(doc()) as never)
        : open(uri),
    )
    const { doc: tokens } = stub.openDocument("/ws/tokens.json", TOKENS)
    const { provideRenameEdits } = stub.renameProviders.at(-1) as {
      provideRenameEdits: (...a: unknown[]) => Promise<stub.WorkspaceEdit>
    }
    const edit = await provideRenameEdits(
      tokens,
      new stub.Position(0, TOKENS.indexOf('"brand"') + 1),
      "accent",
    )
    expect(
      edit.replacements
        .filter(r => r.uri.path === "/ws/App.vue")
        .map(r => r.content),
    ).toEqual(["accent", "Accent", "Accent", "accent"])
  })

  it("a hardcoded value in a style block is replaced in that block's language", async () => {
    stub.settings.global.hardcodedValues = "warning"
    const register = vi.spyOn(
      stub.languages as unknown as Record<string, Fn>,
      "registerCodeActionsProvider",
    )
    registerHardcodedValues(context as never)
    const fixes = register.mock.calls[0][1] as Record<string, Fn>
    const document = { ...doc(), isClosed: false }
    stub.workspace.textDocuments.push(document as never)
    stub.emit("onDidOpenTextDocument", document)
    const found = () =>
      stub.collections
        .get("token-atlas-hardcoded")!
        .get(document.uri.toString()) ?? []
    await vi.waitFor(() => expect(found()).toHaveLength(2))
    const actions = fixes.provideCodeActions(document, undefined, {
      diagnostics: found(),
    }) as unknown as Array<{ title: string }>
    expect(actions.map(a => a.title)).toEqual([
      "Replace with $color-brand",
      "Replace with var(--color-brand)",
    ])
  })
})
