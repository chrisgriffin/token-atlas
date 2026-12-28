/**
 * Carrying a deprecation out (`deprecate.ts`) against the stand-in `vscode`
 * module: Deprecate Token…, Find Deprecated Uses, Remove Deprecated Token,
 * the visual editor's delete guard and the replacement quick fix. What is
 * pinned is the edit each makes, the uses it counts and what it says.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type * as vscode from "vscode"

vi.mock("vscode", () => import("./vscode-stub"))

import * as stub from "./vscode-stub"
import { registerCodeUsageInvalidation } from "../../src/host/codeUsages"
import {
  mayDelete,
  registerDeprecation,
  setDeletePrompt,
  setRemovalPrompt,
} from "../../src/host/deprecate"
import { TokenEditorProvider } from "../../src/host/tokenEditorProvider"
import {
  findResolverFiles,
  findTokenFiles,
  invalidateWorkspaceIndex,
  registerIndexInvalidation,
} from "../../src/host/workspaceIndex"

const PATH = "/ws/colors.tokens.json"
const OTHER = "/ws/brand.tokens.json"
const SHADOW = "/ws/shadow.tokens.json"
const LATE = "/ws/zz.tokens.json"
const GONE = "/ws/gone.tokens.json"
const RESOLVER = "/ws/app.resolver.json"
const SCSS = "/ws/app.scss"
const LOST_CODE = "/ws/lost.scss"

const json = (v: unknown) => JSON.stringify(v, null, 2)

const TOKENS = json({
  color: {
    $type: "color",
    ink: { $value: "#000000" },
    old: { $value: "#111111", $deprecated: "Use {color.ink}." },
    gone: { $value: "#222222", $deprecated: true },
    once: { $value: "#555555", $deprecated: true },
    plain: { $value: "#333333" },
    single: { $value: "#666666" },
    lonely: { $value: "#444444" },
    button: { $value: "{color.old}" },
    alias: { $value: "{color.plain}" },
  },
  list: [{ $value: 1 }],
  meta: { note: 1 },
})
const OTHER_TOKENS = json({
  brand: {
    $type: "color",
    text: { $value: "{color.old}" },
    fill: { $value: "{color.plain}" },
    one: { $value: "{color.once}" },
    two: { $value: "{color.single}" },
  },
})
const SHADOW_TOKENS = json({
  color: { $type: "color", plain: { $value: "#999999" } },
  s: { $type: "color", ref: { $value: "{color.plain}" } },
})
const LATE_TOKENS = json({
  color: {
    $type: "color",
    ink: { $value: "#000001", $deprecated: "Darker than it looks." },
  },
})
const RESOLVER_TEXT = json({
  version: "2025.10",
  resolutionOrder: [
    {
      type: "set",
      name: "a",
      sources: [
        {
          local: {
            $type: "color",
            x: { $value: "{color.old}" },
            y: { $value: "{color.plain}" },
            dead: { $value: "#777777", $deprecated: true },
          },
        },
      ],
    },
  ],
})
const SCSS_TEXT =
  "$color-old: #111; .a { color: $color-old; b: $color-plain; c: $color-ink; }"

/** A code file whose `getText(range)` reads the range, as VS Code's does (one line). */
function codeDoc(path: string, text: string, languageId = "scss") {
  return {
    uri: stub.Uri.file(path),
    languageId,
    version: 1,
    isClosed: false,
    getText: (range?: stub.Range) =>
      range
        ? text.slice(
            (range.start as stub.Position).character,
            (range.end as stub.Position).character,
          )
        : text,
    positionAt: (offset: number) => new stub.Position(0, offset),
    offsetAt: (p: stub.Position) => p.character,
  }
}

type FixProvider = {
  provideCodeActions(
    doc: unknown,
    range: stub.Range,
    context: { diagnostics: stub.Diagnostic[] },
  ): Promise<stub.CodeAction[]>
}
let fixes: FixProvider
let notify: ReturnType<typeof vi.spyOn>
let preferText: ReturnType<typeof vi.spyOn>
let peeks: unknown[][]
/** Opens a file as VS Code would hand it over: code files as code, one of them gone. */
let openFile: (uri: stub.Uri) => Promise<never>
const restores: Array<() => void> = []

const pos = (doc: { getText(): string }, needle: string, after = 1) =>
  new stub.Position(0, doc.getText().indexOf(needle) + after)
const span = (doc: { getText(): string }, needle: string) => {
  const i = doc.getText().indexOf(needle)
  return new stub.Range(
    new stub.Position(0, i),
    new stub.Position(0, i + needle.length),
  )
}
const hint = (
  range: stub.Range,
  source = "Token Atlas",
  code = "deprecated-token",
) =>
  Object.assign(new stub.Diagnostic(range, "deprecated", 3), { source, code })
const run = (id: string, ...args: unknown[]) =>
  stub.commands.executeCommand(`tokenAtlas.${id}`, ...args)
const row = (path: string, keys: string[]) => ({
  uri: stub.Uri.file(path).toString(),
  path: keys,
})
const setEditor = (doc: unknown, active: stub.Position) =>
  Object.assign(stub.window, {
    activeTextEditor: { document: doc, selection: { active } },
  })

beforeEach(() => {
  stub.reset()
  for (const [p, t] of [
    [PATH, TOKENS],
    [OTHER, OTHER_TOKENS],
    [SHADOW, SHADOW_TOKENS],
    [GONE, json({ g: { $type: "number", $value: 1 } })],
    [RESOLVER, RESOLVER_TEXT],
    [SCSS, SCSS_TEXT],
    [LOST_CODE, ".c { color: $color-old; }"],
  ])
    stub.disk.set(p, t)
  stub.settings.global.deprecationWorkflow = true
  const context = { subscriptions: [] } as never
  const register = vi.spyOn(stub.languages, "registerCodeActionsProvider")
  registerIndexInvalidation(context)
  registerCodeUsageInvalidation(context)
  registerDeprecation(context)
  fixes = (register.mock.calls[0] as unknown[])[1] as FixProvider
  stub.emit("onDidChangeWorkspaceFolders")
  invalidateWorkspaceIndex()
  notify = vi.spyOn(TokenEditorProvider, "notify")
  preferText = vi.spyOn(TokenEditorProvider, "preferText")
  peeks = []
  stub.commands.registerCommand(
    "editor.action.showReferences",
    (...args: unknown[]) => peeks.push(args),
  )
  const open = stub.workspace.openTextDocument
  openFile = async (uri: stub.Uri) => {
    if (uri.path === LOST_CODE) throw new Error("ENOENT")
    if (uri.path.endsWith(".scss"))
      return codeDoc(uri.path, stub.disk.get(uri.path)!) as never
    return (await open(uri)) as never
  }
  vi.spyOn(stub.workspace, "openTextDocument").mockImplementation(openFile)
})

afterEach(() => {
  restores.splice(0).forEach(r => r())
  Object.assign(stub.window, { activeTextEditor: undefined })
  vi.restoreAllMocks()
})

/** The token files open in editors, so an edit to them applies. */
function openAll() {
  return {
    colors: stub.openDocument(PATH, TOKENS),
    other: stub.openDocument(OTHER, OTHER_TOKENS),
    resolver: stub.openDocument(RESOLVER, RESOLVER_TEXT),
  }
}

describe("with the deprecation workflow off", () => {
  it("each command says it is off and does nothing", async () => {
    stub.settings.global.deprecationWorkflow = false
    const { colors } = openAll()
    expect(await run("deprecateToken", row(PATH, ["color", "ink"]))).toBe(false)
    expect(
      await run("findDeprecatedUses", row(PATH, ["color", "old"])),
    ).toEqual([])
    expect(
      await run("removeDeprecatedToken", row(PATH, ["color", "gone"])),
    ).toBe(false)
    const off =
      "The deprecation workflow is off. Turn on the tokenAtlas.deprecationWorkflow setting to use it."
    expect(stub.shown).toEqual([off, off, off])
    expect(colors.doc.getText()).toBe(TOKENS)
  })

  it("the delete guard lets a token that is not deprecated go", async () => {
    stub.settings.global.deprecationWorkflow = false
    const { colors } = openAll()
    expect(await mayDelete(colors.doc as never, ["color", "plain"])).toBe(true)
  })

  it("the quick fix is not offered", async () => {
    stub.settings.global.deprecationWorkflow = false
    const { colors } = openAll()
    const at = span(colors.doc, "color.old}")
    expect(
      await fixes.provideCodeActions(colors.doc, at, {
        diagnostics: [hint(at)],
      }),
    ).toEqual([])
  })
})

describe("Deprecate Token…", () => {
  it("asks for a reason and a replacement, and writes both", async () => {
    const { colors } = openAll()
    stub.prompts.inputAnswer = "Too dark."
    stub.prompts.pickAnswer = { label: "color.plain", key: "color.plain" }
    expect(await run("deprecateToken", row(PATH, ["color", "ink"]))).toBe(true)
    const [{ items }] = stub.prompts.quickPicks as Array<{
      items: Array<{ label: string }>
    }>
    expect(items[0]).toEqual({ label: "No replacement", key: "" })
    expect(items.map(i => i.label)).toContain("color.plain")
    expect(JSON.parse(colors.doc.getText()).color.ink.$deprecated).toBe(
      "Too dark; use {color.plain} instead",
    )
  })

  it("offers the current reason, and stops when either prompt is cancelled", async () => {
    const { colors } = openAll()
    expect(await run("deprecateToken", row(PATH, ["color", "old"]))).toBe(false)
    expect(stub.prompts.inputBoxes).toEqual([
      expect.objectContaining({ value: "Use {color.ink}." }),
    ])
    stub.prompts.inputAnswer = "Old."
    expect(await run("deprecateToken", row(PATH, ["color", "old"]))).toBe(false)
    expect(colors.doc.getText()).toBe(TOKENS)
  })

  describe("with a reason that names its replacement", () => {
    /** Deprecates color.ink for `reason`, `pick` choosing in the replacement list. */
    const deprecateInk = async (
      reason: string,
      pick: (items: vscode.QuickPickItem[]) => unknown,
    ) => {
      const { colors } = openAll()
      stub.prompts.inputAnswer = reason
      vi.spyOn(stub.window, "showQuickPick").mockImplementation(async items =>
        pick(items as vscode.QuickPickItem[]),
      )
      expect(await run("deprecateToken", row(PATH, ["color", "ink"]))).toBe(
        true,
      )
      return JSON.parse(colors.doc.getText()).color.ink.$deprecated
    }

    // VS Code opens a list on its first item, so that is what Enter picks.
    it.each([
      "use {color.plain} instead; see {color.single}",
      "use {color.typo} instead; see {color.single}",
    ])(
      "Enter on the untouched replacement list keeps the reason as typed: %s (#214)",
      async reason => {
        expect(await deprecateInk(reason, items => items[0])).toBe(reason)
      },
    )

    it("lists that token once, and No replacement takes out every reference (#214)", async () => {
      let labels: string[] = []
      expect(
        await deprecateInk(
          "use {color.plain} instead; see {color.single}",
          items => {
            labels = items.map(i => i.label)
            return items.find(i => i.label === "No replacement")
          },
        ),
      ).toBe("see color.single")
      expect(labels.slice(0, 2)).toEqual(["color.plain", "No replacement"])
      expect(labels.filter(l => l === "color.plain")).toHaveLength(1)
    })
  })

  it("takes the reason and replacement as arguments without asking", async () => {
    const { colors } = openAll()
    const uri = stub.Uri.file(PATH)
    expect(
      await run("deprecateToken", uri, ["color", "lonely"], "Unused.", ""),
    ).toBe(true)
    expect(stub.prompts.inputBoxes).toEqual([])
    expect(JSON.parse(colors.doc.getText()).color.lonely.$deprecated).toBe(
      "Unused.",
    )
  })

  it("deprecates the token under the cursor, its value included", async () => {
    const { colors } = openAll()
    setEditor(colors.doc, pos(colors.doc, '"#444444"'))
    expect(await run("deprecateToken", undefined, undefined, "No.", "")).toBe(
      true,
    )
    expect(JSON.parse(colors.doc.getText()).color.lonely.$deprecated).toBe(
      "No.",
    )
  })

  it("deprecates a token written inline in a resolver", async () => {
    const { resolver } = openAll()
    setEditor(resolver.doc, pos(resolver.doc, '"y"'))
    expect(await run("deprecateToken", undefined, undefined, "Gone.", "")).toBe(
      true,
    )
    const local = JSON.parse(resolver.doc.getText()).resolutionOrder[0]
      .sources[0].local
    expect(local.y.$deprecated).toBe("Gone.")
  })

  it("asks for the cursor when nothing names a token", async () => {
    const { colors } = openAll()
    const message = "Put the cursor on a token to deprecate it."
    // No editor; a path the file lacks; a JSON file with no tokens; the root;
    // an array; a key that is no token.
    expect(await run("deprecateToken")).toBe(false)
    expect(
      await run("deprecateToken", stub.Uri.file(PATH), ["color", "nope"]),
    ).toBe(false)
    const plain = stub.openDocument("/ws/plain.json", '{ "a": 1 }').doc
    setEditor(plain, pos(plain, '"a"'))
    expect(await run("deprecateToken")).toBe(false)
    setEditor(colors.doc, new stub.Position(0, 0))
    expect(await run("deprecateToken")).toBe(false)
    setEditor(colors.doc, pos(colors.doc, '"$value": 1'))
    expect(await run("deprecateToken")).toBe(false)
    setEditor(colors.doc, pos(colors.doc, '"note"'))
    expect(await run("deprecateToken")).toBe(false)
    expect(stub.shown).toEqual(Array(6).fill(message))
  })

  it("asks for the cursor outside a resolver's inline sources", async () => {
    const { resolver } = openAll()
    setEditor(resolver.doc, pos(resolver.doc, '"version"'))
    expect(await run("deprecateToken")).toBe(false)
    expect(stub.shown).toEqual(["Put the cursor on a token to deprecate it."])
  })
})

describe("Find Deprecated Uses", () => {
  it("lists every use across token files, inline sources and code", async () => {
    await findTokenFiles()
    await findResolverFiles()
    stub.disk.delete(GONE) // found by the scan, unreadable since
    const { colors } = openAll()
    const uses = (await run(
      "findDeprecatedUses",
      row(PATH, ["color", "old"]),
    )) as stub.Location[]
    expect(uses.map(u => u.uri.path)).toEqual([OTHER, PATH, RESOLVER, SCSS])
    expect(preferText).toHaveBeenCalledWith(colors.doc.uri)
    expect(peeks).toEqual([[colors.doc.uri, pos(colors.doc, '"old"', 0), uses]])
  })

  it("opens the peek without marking the file when given the token directly", async () => {
    openAll()
    await run("findDeprecatedUses", stub.Uri.file(PATH), ["color", "old"])
    expect(peeks).toHaveLength(1)
    expect(preferText).not.toHaveBeenCalled()
  })

  it("peeks at the top when the token left the file while its uses were counted", async () => {
    const { colors } = openAll()
    vi.mocked(stub.workspace.openTextDocument).mockImplementation(
      async (uri: stub.Uri) => {
        const doc = await openFile(uri)
        if (uri.path === OTHER) colors.edit("{}")
        return doc
      },
    )
    await run("findDeprecatedUses", stub.Uri.file(PATH), ["color", "old"])
    expect(peeks[0][1]).toEqual(new stub.Position(0, 0))
  })

  it("says so for a token that is not deprecated, or no longer used", async () => {
    openAll()
    expect(
      await run("findDeprecatedUses", row(PATH, ["color", "ink"])),
    ).toEqual([])
    expect(
      await run("findDeprecatedUses", row(PATH, ["color", "gone"])),
    ).toEqual([])
    expect(await run("findDeprecatedUses")).toEqual([])
    expect(stub.shown).toEqual([
      '"color.ink" is not deprecated.',
      '"color.gone" has no remaining uses: it can be removed.',
      "Put the cursor on a deprecated token first.",
    ])
    expect(peeks).toEqual([])
  })

  it("counts no code uses for a token the workspace index has undeprecated", async () => {
    stub.disk.set(LATE, LATE_TOKENS)
    openAll()
    stub.openDocument(LATE, LATE_TOKENS)
    expect(
      await run("findDeprecatedUses", row(LATE, ["color", "ink"])),
    ).toEqual([])
  })
})

describe("Remove Deprecated Token", () => {
  it("removes a deprecated token nothing uses, and tells the editor", async () => {
    const { colors } = openAll()
    expect(
      await run("removeDeprecatedToken", row(PATH, ["color", "gone"])),
    ).toBe(true)
    expect(JSON.parse(colors.doc.getText()).color).not.toHaveProperty("gone")
    expect(notify).toHaveBeenCalledWith(colors.doc.uri, {
      type: "deleted",
      path: ["color", "gone"],
    })
  })

  it("removes a deprecated token in a resolver's inline source", async () => {
    const { resolver } = openAll()
    expect(
      await run("removeDeprecatedToken", row(RESOLVER, ["local", "dead"])),
    ).toBe(true)
    expect(notify).toHaveBeenCalledWith(resolver.doc.uri, {
      type: "deleted",
      path: ["resolutionOrder", "0", "sources", "0", "local", "dead"],
    })
  })

  it("warns with the count while it is used, and keeps it unless confirmed", async () => {
    const { colors } = openAll()
    expect(
      await run("removeDeprecatedToken", row(PATH, ["color", "once"])),
    ).toBe(false)
    expect(stub.shown).toEqual([
      '"color.once" is deprecated and still has 1 use. Remove it anyway?',
    ])
    const asked: string[] = []
    restores.push(
      setRemovalPrompt(async message => {
        asked.push(message)
        return true
      }),
    )
    expect(
      await run("removeDeprecatedToken", row(PATH, ["color", "old"])),
    ).toBe(true)
    expect(asked).toEqual([
      '"color.old" is deprecated and still has 4 uses. Remove it anyway?',
    ])
    expect(JSON.parse(colors.doc.getText()).color).not.toHaveProperty("old")
  })

  it("tells the editor nothing when VS Code refuses the edit", async () => {
    openAll()
    stub.applyEditRefuses.value = true
    expect(
      await run("removeDeprecatedToken", row(PATH, ["color", "gone"])),
    ).toBe(false)
    expect(notify).not.toHaveBeenCalled()
  })

  it("refuses a token that is not deprecated, and asks for the cursor without one", async () => {
    openAll()
    expect(
      await run("removeDeprecatedToken", row(PATH, ["color", "ink"])),
    ).toBe(false)
    expect(await run("removeDeprecatedToken")).toBe(false)
    expect(stub.shown).toEqual([
      '"color.ink" is not deprecated. Deprecate it first, move its uses, then remove it.',
      "Put the cursor on a deprecated token to remove it.",
    ])
  })
})

describe("the visual editor's delete guard", () => {
  it("lets a token go that is gone, deprecated and unused, or unused", async () => {
    const { colors } = openAll()
    for (const name of ["nope", "gone", "lonely"])
      expect(await mayDelete(colors.doc as never, ["color", name])).toBe(true)
  })

  it("keeps a deprecated token still used unless the removal is confirmed", async () => {
    const { colors } = openAll()
    restores.push(setRemovalPrompt(async () => false))
    expect(await mayDelete(colors.doc as never, ["color", "old"])).toBe(false)
  })

  it("asks to deprecate instead, counting uses in code and other files but not where the key is redefined", async () => {
    const { colors } = openAll()
    const asked: string[] = []
    const answers = [
      { action: "delete" as const },
      undefined,
      {
        action: "deprecate" as const,
        reason: "Retired.",
        replacement: "color.ink",
      },
    ]
    restores.push(
      setDeletePrompt(async message => {
        asked.push(message)
        return answers.shift()
      }),
    )
    expect(await mayDelete(colors.doc as never, ["color", "plain"])).toBe(true)
    expect(await mayDelete(colors.doc as never, ["color", "single"])).toBe(
      false,
    )
    expect(await mayDelete(colors.doc as never, ["color", "plain"])).toBe(false)
    expect(asked).toEqual([
      '"color.plain" still has 4 uses. Deprecate it instead?',
      '"color.single" still has 1 use. Deprecate it instead?',
      '"color.plain" still has 4 uses. Deprecate it instead?',
    ])
    expect(JSON.parse(colors.doc.getText()).color.plain.$deprecated).toBe(
      "Retired; use {color.ink} instead",
    )
  })

  it("asks with VS Code's own warning when no test answers it", async () => {
    const { colors } = openAll()
    const warn = vi.spyOn(stub.window, "showWarningMessage")
    warn.mockResolvedValueOnce("Delete anyway" as never)
    expect(await mayDelete(colors.doc as never, ["color", "single"])).toBe(true)
    warn.mockResolvedValueOnce("Deprecate instead" as never)
    expect(await mayDelete(colors.doc as never, ["color", "single"])).toBe(
      false,
    )
    // Deprecate instead asks for the reason; dismissed, nothing changes.
    expect(stub.prompts.inputBoxes).toHaveLength(1)
    warn.mockResolvedValueOnce(undefined as never)
    expect(await mayDelete(colors.doc as never, ["color", "single"])).toBe(
      false,
    )
    expect(warn).toHaveBeenCalledWith(
      '"color.single" still has 1 use. Deprecate it instead?',
      { modal: true },
      "Deprecate instead",
      "Delete anyway",
    )
    expect(colors.doc.getText()).toBe(TOKENS)
  })

  it("#181 the keys return to the table: the removal warning focuses the editor once it closes", async () => {
    const { colors } = openAll()
    const focused = vi.fn()
    const command = stub.commands.registerCommand(
      "workbench.action.focusActiveEditorGroup",
      focused,
    )
    restores.push(() => command.dispose())
    // The panel's Delete, then the right-click menu's Remove.
    await mayDelete(colors.doc as never, ["color", "old"])
    expect(focused).toHaveBeenCalledTimes(1)
    await run("removeDeprecatedToken", row(PATH, ["color", "old"]))
    expect(focused).toHaveBeenCalledTimes(2)
  })
})

describe("the replacement quick fix", () => {
  it("switches a token file's use to the replacement", async () => {
    const { colors } = openAll()
    const at = span(colors.doc, "color.old}")
    const [action, ...rest] = await fixes.provideCodeActions(colors.doc, at, {
      diagnostics: [hint(at)],
    })
    expect(rest).toEqual([])
    expect(action.title).toBe("Replace {color.old} with {color.ink}")
    expect(action.edit!.replacements.map(r => r.content)).toEqual([
      '"{color.ink}"',
    ])
    expect(action.diagnostics).toHaveLength(1)
  })

  it("switches a use in a resolver's inline source", async () => {
    const { resolver } = openAll()
    const at = span(resolver.doc, "color.old}")
    const actions = await fixes.provideCodeActions(resolver.doc, at, {
      diagnostics: [hint(at)],
    })
    expect(actions.map(a => a.title)).toEqual([
      "Replace {color.old} with {color.ink}",
    ])
  })

  it("offers nothing without a deprecation hint in range", async () => {
    const { colors } = openAll()
    const at = span(colors.doc, "color.old}")
    const elsewhere = span(colors.doc, '"#000000"')
    for (const d of [
      hint(at, "eslint"),
      hint(at, "Token Atlas", "unresolved"),
      hint(elsewhere),
    ])
      expect(
        await fixes.provideCodeActions(colors.doc, at, { diagnostics: [d] }),
      ).toEqual([])
  })

  it("offers nothing for a use with no replacement, or outside the range", async () => {
    const doc = stub.openDocument(
      "/ws/uses.tokens.json",
      json({
        u: {
          $type: "color",
          a: { $value: "{color.gone}" },
          b: { $value: "{color.old}" },
        },
      }),
    ).doc
    await findTokenFiles()
    const at = span(doc, "color.gone}")
    expect(
      await fixes.provideCodeActions(doc, at, { diagnostics: [hint(at)] }),
    ).toEqual([])
  })

  it("offers nothing where a duplicate key's first copy holds no reference", async () => {
    const text =
      '{"t":{"$type":"color","$value":"#ffffff"},"t":{"$type":"color","$value":"{color.old}"}}'
    const doc = stub.openDocument("/ws/dup.tokens.json", text).doc
    const at = span(doc, "#ffffff")
    expect(
      await fixes.provideCodeActions(doc, at, { diagnostics: [hint(at)] }),
    ).toEqual([])
  })

  it("switches a use in code to the replacement's name", async () => {
    // Two uses; only the one in range is offered.
    const doc = codeDoc(SCSS, `${SCSS_TEXT} .z { color: $color-old; }`)
    const at = span(doc, "$color-old;")
    const actions = await fixes.provideCodeActions(doc, at, {
      diagnostics: [hint(at)],
    })
    expect(actions.map(a => a.title)).toEqual([
      "Replace {color.old} with {color.ink}",
    ])
    expect(actions[0].edit!.replacements.map(r => r.content)).toEqual([
      "$color-ink",
    ])
  })

  it("offers nothing in generated code", async () => {
    const generated = codeDoc("/ws/gen.scss", `// Do not edit\n${SCSS_TEXT}`)
    const at = span(generated, "$color-old;")
    expect(
      await fixes.provideCodeActions(generated, at, {
        diagnostics: [hint(at)],
      }),
    ).toEqual([])
  })

  it("offers nothing for a replacement whose name cannot be spelled in code", async () => {
    stub.disk.set(
      "/ws/odd.tokens.json",
      json({
        "-": { $type: "color", $value: "#000000" },
        odd: { $type: "color", $value: "#010101", $deprecated: "Use {-}." },
      }),
    )
    const odd = codeDoc("/ws/odd.scss", ".o { color: $odd; }")
    const there = span(odd, "$odd")
    expect(
      await fixes.provideCodeActions(odd, there, {
        diagnostics: [hint(there)],
      }),
    ).toEqual([])
  })

  it("offers nothing for a use whose key a duplicate hides from the tree", async () => {
    const text =
      '{"t":{"$type":"color"},"t":{"$type":"color","$value":"{color.old}"}}'
    const doc = stub.openDocument("/ws/hidden.tokens.json", text).doc
    const at = span(doc, "color.old")
    expect(
      await fixes.provideCodeActions(doc, at, { diagnostics: [hint(at)] }),
    ).toEqual([])
  })
})
