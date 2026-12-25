/**
 * Per-mode references (`$extensions.mode`, #148) through the host's own
 * providers, over the 09-inline-modes set on the stand-in disk: find
 * references, completion, inlay hints, F2 and the unused-token check.
 */
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

vi.mock("vscode", () => import("./vscode-stub"))

import * as stub from "./vscode-stub"
import { registerDiagnostics } from "../../src/host/diagnostics"
import { registerLanguageFeatures } from "../../src/host/languageFeatures"
import { applyRename } from "../../src/host/rename"
import { invalidateWorkspaceIndex } from "../../src/host/workspaceIndex"

const SET = join(__dirname, "../fixtures/architectures/09-inline-modes")
const PRIMITIVES = "/ws/primitives/color.json"
const SEMANTICS = "/ws/semantics/color.json"
const read = (path: string) =>
  readFileSync(join(SET, path.replace("/ws/", "")), "utf8")

const live = { isCancellationRequested: false }
type Fn = (...args: unknown[]) => Promise<unknown>
const provider = (kind: string) =>
  stub.providers.find(p => p.kind === kind)!.provider as Record<string, Fn>
const at = (doc: stub.StubDocument, needle: string, delta = 1) =>
  new stub.Position(0, doc.getText().indexOf(needle) + delta)
const open = (path: string, text = read(path)) =>
  stub.openDocument(path, text).doc
const offset = (p: unknown) => (p as stub.Position).character

let subscriptions: Array<{ dispose(): unknown }>
beforeEach(() => {
  stub.reset()
  stub.disk.set(PRIMITIVES, read(PRIMITIVES))
  stub.disk.set(SEMANTICS, read(SEMANTICS))
  invalidateWorkspaceIndex()
  subscriptions = []
  registerLanguageFeatures({ subscriptions } as never)
})
afterEach(() => {
  for (const s of subscriptions) s.dispose()
})

it("finds a token used only by a dark value (#148)", async () => {
  const doc = open(PRIMITIVES)
  const found = (await provider("references").provideReferences(
    doc,
    at(doc, '"950"'),
    {},
    live,
  )) as stub.Location[]
  expect(found.map(l => [l.uri.path, offset(l.range.start)])).toEqual([
    [SEMANTICS, read(SEMANTICS).indexOf('"canvas"')],
  ])
})

it("renames the dark alias in the other file (#148)", async () => {
  const doc = open(PRIMITIVES)
  const semantics = open(SEMANTICS)
  await applyRename(doc as never, ["color", "neutral", "950"], "1000")
  expect(semantics.getText()).toContain('"dark": "{color.neutral.1000}"')
  expect(semantics.getText()).not.toContain("neutral.950")
})

it("completes in a dark value with what each token is in dark (#148)", async () => {
  const doc = open(
    "/ws/semantics/edit.json",
    '{"x":{"$type":"color","$value":"{color.white}","$extensions":{"mode":{"dark":"{"}}}}',
  )
  const items = (await provider("completion").provideCompletionItems(
    doc,
    at(doc, '"{"', 2),
    live,
  )) as Array<stub.CompletionItem & { label: { label: string } }>
  const detail = (key: string) => items.find(i => i.label.label === key)?.detail
  expect(detail("color.bg.canvas")).toBe("#0a0a0a")
  expect(detail("color.neutral.50")).toBe("#fafafa")
  expect(detail("x")).toBeUndefined()
})

it("hints each mode's own value, and nothing twice on a $ref token (#148)", async () => {
  const text = JSON.stringify({
    page: {
      $type: "color",
      $value: "{color.bg.canvas}",
      $extensions: {
        mode: { light: "{color.bg.canvas}", dark: "{color.bg.canvas}" },
      },
    },
    link: { $ref: "#/page", $description: "{color.white}" },
  })
  const doc = open("/ws/semantics/page.json", text)
  const hints = (await provider("inlayHints").provideInlayHints(
    doc,
    new stub.Range(new stub.Position(0, 0), new stub.Position(0, text.length)),
    live,
  )) as Array<{ label: string }>
  expect(hints.map(h => h.label)).toEqual([
    "= #ffffff",
    "= #ffffff",
    "= #0a0a0a",
  ])
})

it("does not call a token a dark value uses unused (#148)", async () => {
  stub.settings.global.unusedTokens = "hint"
  registerDiagnostics({ subscriptions } as never)
  const doc = open(PRIMITIVES)
  const unused = () =>
    stub.collections.get("token-atlas-unused")!.get(doc.uri.toString())
  await vi.waitFor(() => expect(unused()).toBeDefined())
  expect(unused()).toEqual([])
})
