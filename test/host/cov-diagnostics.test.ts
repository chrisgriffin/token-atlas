/**
 * What `registerDiagnostics` publishes, collection by collection, against the
 * stand-in `vscode` module: token documents, resolver documents, code
 * documents, the lint config, path collisions and unused tokens, and the
 * events that make each of them refresh.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("vscode", () => import("./vscode-stub"))

import * as stub from "./vscode-stub"
import { diagnosable, registerDiagnostics } from "../../src/host/diagnostics"
import { registerCodeUsageInvalidation } from "../../src/host/codeUsages"
import {
  buildWorkspaceIndex,
  invalidateWorkspaceIndex,
  registerIndexInvalidation,
  setActiveSet,
} from "../../src/host/workspaceIndex"

type Disposable = { dispose(): void }

async function waitFor(check: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 200; i++) {
    if (check()) return
    await new Promise(r => setTimeout(r, 10))
  }
  throw new Error(`timed out waiting for ${what}`)
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

/** Let every check started so far finish. */
async function settle(): Promise<void> {
  await buildWorkspaceIndex()
  await sleep(30)
}

const json = (value: unknown) => JSON.stringify(value)
const uriKey = (path: string) => stub.Uri.file(path).toString()
/** The diagnostics `name` holds for `path`, if any. */
const published = (name: string, path: string) =>
  stub.collections.get(name)?.get(uriKey(path))
const messages = (name: string, path: string) =>
  published(name, path)?.map(d => d.message)
const start = (d: stub.Diagnostic) => (d.range.start as stub.Position).character

/** A document under another scheme, as a diff's `git:` side is. */
function foreign(
  path: string,
  text: string,
  scheme: string,
  languageId = "json",
) {
  const uri = stub.Uri.file(path)
  Object.defineProperty(uri, "scheme", { value: scheme })
  return {
    uri,
    languageId,
    version: 1,
    isClosed: false,
    getText: () => text,
    positionAt: (offset: number) => new stub.Position(0, offset),
  }
}

let context: { subscriptions: Disposable[] }
const setEditor = (value: unknown) =>
  ((stub.window as { activeTextEditor: unknown }).activeTextEditor = value)

beforeEach(() => {
  stub.reset()
  context = { subscriptions: [] }
  registerIndexInvalidation(context as never)
  setActiveSet([])
  invalidateWorkspaceIndex()
})

afterEach(() => {
  setEditor(undefined)
  for (const d of context.subscriptions) d.dispose()
})

/**
 * Register diagnostics, then change the folders: that drops the lint config
 * and the code scans an earlier test cached, as a folder change does.
 */
const register = () => {
  registerCodeUsageInvalidation(context as never)
  registerDiagnostics(context as never)
  stub.emit("onDidChangeWorkspaceFolders", {})
}

describe("diagnosable", () => {
  it("is true for a file, an untitled buffer and a workspace folder's file under another scheme", () => {
    expect(
      diagnosable(stub.openDocument("/ws/a.json", "{}").doc as never),
    ).toBe(true)
    expect(diagnosable(foreign("/x/u.json", "", "untitled") as never)).toBe(
      true,
    )
    expect(diagnosable(foreign("/ws/v.json", "", "vscode-vfs") as never)).toBe(
      true,
    )
  })

  it("is false for a second view of a file outside the workspace, and nothing is published for it", async () => {
    register()
    const doc = foreign(
      "/elsewhere/a.json",
      json({ a: { $type: "color", $value: "{nowhere}" } }),
      "git",
    )
    expect(diagnosable(doc as never)).toBe(false)
    stub.emit("onDidOpenTextDocument", doc)
    await settle()
    expect(published("token-atlas", "/elsewhere/a.json")).toBeUndefined()
  })
})

describe("token documents", () => {
  it("reports validation errors on the key, deprecated references as struck-through hints, and syntax errors at their offset", async () => {
    register()
    const text = json({
      light: {
        $type: "number",
        bad: { $value: "x" },
        uses: { $value: "{old}" },
      },
      old: { $type: "number", $value: 1, $deprecated: "Use new." },
    })
    stub.openDocument("/ws/t.json", text)
    await waitFor(
      () => (published("token-atlas", "/ws/t.json")?.length ?? 0) >= 2,
      "the token document's problems",
    )
    const [error, hint] = published("token-atlas", "/ws/t.json")!
    expect(error.message).toBe(
      "number $value must be a number (DTCG 2025.10); got a string.",
    )
    expect(error.severity).toBe(stub.DiagnosticSeverity.Error)
    expect(error.code).toBeUndefined()
    expect(start(error)).toBe(text.indexOf('"bad"'))
    expect(hint.message).toBe("{old} is deprecated: Use new.")
    expect(hint.severity).toBe(stub.DiagnosticSeverity.Hint)
    expect(hint.code).toBe("deprecated-token")
    expect(hint.tags).toEqual([stub.DiagnosticTag.Deprecated])
    // The reference string itself, quotes excluded.
    expect(start(hint)).toBe(text.indexOf('"{old}"') + 1)
    expect((hint.range.end as stub.Position).character).toBe(
      text.indexOf('"{old}"') + 6,
    )

    const broken = '{"a": {"$value": 1,}} }'
    stub.openDocument("/ws/broken.json", broken)
    await waitFor(
      () => (published("token-atlas", "/ws/broken.json")?.length ?? 0) > 0,
      "the syntax error",
    )
    const [syntax] = published("token-atlas", "/ws/broken.json")!
    expect(syntax.message).toMatch(/^JSON syntax error/)
    expect(start(syntax)).toBe(broken.lastIndexOf("}"))
  })

  it("puts a deprecated reference it cannot find a key for at the document start", async () => {
    register()
    // Duplicate keys: the parse keeps the last `x`, the tree finds the first.
    const text =
      '{"old": {"$type": "number", "$value": 1, "$deprecated": true},' +
      ' "x": {"$type": "number"}, "x": {"$type": "number", "$value": "{old}"}}'
    stub.openDocument("/ws/dup.json", text)
    await waitFor(
      () => (published("token-atlas", "/ws/dup.json")?.length ?? 0) > 0,
      "the deprecation hint",
    )
    const [hint] = published("token-atlas", "/ws/dup.json")!
    expect(hint.message).toBe("{old} is deprecated.")
    expect(start(hint)).toBe(0)
  })

  it("clears a token document's problems when validation is off, and a JSON file that stopped sniffing as tokens", async () => {
    register()
    const editor = stub.openDocument(
      "/ws/t.json",
      json({ a: { $type: "color", $value: "{nowhere}" } }),
    )
    await waitFor(
      () => published("token-atlas", "/ws/t.json") !== undefined,
      "the first check",
    )
    editor.edit(json({ plain: true }))
    stub.emit("onDidOpenTextDocument", editor.doc)
    await settle()
    expect(published("token-atlas", "/ws/t.json")).toBeUndefined()

    editor.edit(json({ a: { $type: "color", $value: "{nowhere}" } }))
    stub.emit("onDidOpenTextDocument", editor.doc)
    await waitFor(
      () => published("token-atlas", "/ws/t.json") !== undefined,
      "the check after tokens came back",
    )
    stub.settings.global.validation = "off"
    stub.emit("onDidOpenTextDocument", editor.doc)
    await settle()
    expect(published("token-atlas", "/ws/t.json")).toBeUndefined()
  })

  it("reports a token inherited through $extends on nothing it has no key for", async () => {
    // A lint config whose findings land on `light` only: `dark` inherits.
    stub.disk.set(
      "/ws/token-atlas.lint.json",
      json({ naming: { case: "camelCase" } }),
    )
    register()
    const text = json({
      light: { $type: "number", Bad_Name: { $value: 1 } },
      dark: { $extends: "{light}" },
    })
    stub.openDocument("/ws/t.json", text)
    await waitFor(
      () => (published("token-atlas", "/ws/t.json")?.length ?? 0) > 0,
      "the lint finding",
    )
    const [finding] = published("token-atlas", "/ws/t.json")!
    expect(finding.message).toBe('"Bad_Name" is not camelCase.')
    expect(finding.code).toBe("token-atlas/name-case")
    expect(finding.severity).toBe(stub.DiagnosticSeverity.Warning)
    expect(start(finding)).toBe(text.indexOf('"Bad_Name"'))
    expect(published("token-atlas", "/ws/t.json")).toHaveLength(1)
  })

  it("lints only a document in a workspace folder", async () => {
    stub.disk.set(
      "/ws/token-atlas.lint.json",
      json({ naming: { case: "camelCase" } }),
    )
    register()
    stub.openDocument(
      "/out/t.json",
      json({ Bad_Name: { $type: "color", $value: "{nowhere}" } }),
    )
    await waitFor(
      () => published("token-atlas", "/out/t.json") !== undefined,
      "the check",
    )
    expect(messages("token-atlas", "/out/t.json")).toEqual([
      "Unresolved reference: {nowhere}",
    ])
  })
})

describe("code documents", () => {
  const TOKENS = json({
    color: {
      $type: "color",
      old: { $value: "#000000", $deprecated: "Use color.new." },
      new: { $value: "#ffffff" },
    },
  })

  it("hints every use of a deprecated token's exported name, and clears them when validation is off", async () => {
    stub.disk.set("/ws/colors.tokens.json", TOKENS)
    register()
    const css =
      ".a { color: var(--color-old); }\n.b { color: var(--color-new); }\n"
    const editor = stub.openDocument("/ws/site.css", css, "css")
    await waitFor(
      () =>
        (published("token-atlas-deprecated", "/ws/site.css")?.length ?? 0) > 0,
      "the deprecation hint",
    )
    const [hint] = published("token-atlas-deprecated", "/ws/site.css")!
    expect(hint.message).toBe("{color.old} is deprecated: Use color.new.")
    expect(hint.code).toBe("deprecated-token")
    expect(published("token-atlas-deprecated", "/ws/site.css")).toHaveLength(1)

    stub.settings.global.validation = "off"
    stub.emit("onDidOpenTextDocument", editor.doc)
    await settle()
    expect(published("token-atlas-deprecated", "/ws/site.css")).toBeUndefined()
  })

  it("rechecks a code document once typing pauses, and a close cancels the pending check", async () => {
    stub.disk.set("/ws/colors.tokens.json", TOKENS)
    register()
    const editor = stub.openDocument("/ws/site.css", ".a {}\n", "css")
    await waitFor(
      () => published("token-atlas-deprecated", "/ws/site.css") !== undefined,
      "the first check",
    )
    expect(published("token-atlas-deprecated", "/ws/site.css")).toEqual([])
    editor.edit(".a { color: var(--color-old); }\n")
    await waitFor(
      () =>
        (published("token-atlas-deprecated", "/ws/site.css")?.length ?? 0) > 0,
      "the recheck after typing",
    )

    editor.edit(".a {}\n")
    editor.close()
    await sleep(300)
    expect(published("token-atlas-deprecated", "/ws/site.css")).toBeUndefined()
  })

  it("ignores an edit in a document that is neither tokens nor code", async () => {
    register()
    const editor = stub.openDocument("/ws/notes.md", "# notes", "markdown")
    await settle()
    const timers = vi.spyOn(globalThis, "setTimeout")
    editor.edit("# more notes")
    expect(timers).not.toHaveBeenCalled()
    timers.mockRestore()
  })
})

describe("resolver documents", () => {
  it("reports its problems, missing sources once each, a pointer with no group, and deprecated references in inline tokens", async () => {
    stub.disk.set(
      "/ws/a.tokens.json",
      json({ color: { $type: "color", ink: { $value: "#000000" } } }),
    )
    stub.disk.set(
      "/ws/old.tokens.json",
      json({ old: { $type: "number", $value: 1, $deprecated: true } }),
    )
    register()
    const text = json({
      version: "2025.10",
      sets: {
        s: {
          sources: [
            { x: { $type: "number", $value: "{old}" } },
            { $ref: "missing.json" },
            { $ref: "a.tokens.json#/nope" },
            { $ref: "a.tokens.json#/color" },
            { $ref: "#/nowhere" },
          ],
        },
      },
      modifiers: {
        theme: {
          contexts: { light: [{ $ref: "a.tokens.json" }] },
        },
      },
      resolutionOrder: [
        { $ref: "#/sets/s" },
        { $ref: "#/sets/s" },
        { $ref: "#/modifiers/theme" },
        { $ref: "other.json" },
      ],
    })
    stub.openDocument("/ws/theme.resolver.json", text)
    await waitFor(
      () =>
        (published("token-atlas-resolver", "/ws/theme.resolver.json")?.length ??
          0) >= 6,
      "the resolver's problems",
    )
    const diags = published("token-atlas-resolver", "/ws/theme.resolver.json")!
    expect(diags.map(d => [d.message, d.severity])).toEqual([
      [
        'Modifier "theme" has one context; a set says the same thing.',
        stub.DiagnosticSeverity.Warning,
      ],
      [
        "A resolutionOrder reference must point into this document; it is skipped.",
        stub.DiagnosticSeverity.Warning,
      ],
      ["{old} is deprecated.", stub.DiagnosticSeverity.Hint],
      ["File not found: missing.json", stub.DiagnosticSeverity.Warning],
      [
        "No token group at a.tokens.json#/nope",
        stub.DiagnosticSeverity.Warning,
      ],
      ["No token group at #/nowhere", stub.DiagnosticSeverity.Warning],
    ])
    expect(start(diags[2])).toBe(text.indexOf('"{old}"') + 1)
    expect(start(diags[3])).toBe(text.indexOf('"$ref":"missing.json"'))
  })

  it("reports a resolver's syntax error at its offset and a missing version on the document", async () => {
    register()
    const broken = '{"resolutionOrder": [}'
    stub.openDocument("/ws/broken.resolver.json", broken)
    await waitFor(
      () =>
        published("token-atlas-resolver", "/ws/broken.resolver.json") !==
        undefined,
      "the syntax error",
    )
    const [syntax] = published(
      "token-atlas-resolver",
      "/ws/broken.resolver.json",
    )!
    expect(syntax.message).toMatch(/^JSON syntax error/)
    expect(syntax.severity).toBe(stub.DiagnosticSeverity.Error)
    expect(start(syntax)).toBe(broken.indexOf("}"))

    stub.openDocument("/ws/bare.resolver.json", '{"resolutionOrder": []}')
    await waitFor(
      () =>
        published("token-atlas-resolver", "/ws/bare.resolver.json") !==
        undefined,
      "the missing version",
    )
    const [missing] = published(
      "token-atlas-resolver",
      "/ws/bare.resolver.json",
    )!
    expect(missing.message).toBe('"version" is required: "2025.10".')
    expect(start(missing)).toBe(0)
  })

  it("is not checked as a resolver with validation off", async () => {
    stub.settings.global.validation = "off"
    register()
    stub.openDocument("/ws/bare.resolver.json", '{"resolutionOrder": []}')
    await settle()
    expect(
      published("token-atlas-resolver", "/ws/bare.resolver.json"),
    ).toBeUndefined()
    expect(published("token-atlas", "/ws/bare.resolver.json")).toBeUndefined()
  })
})

describe("the lint config", () => {
  it("reports the config's own problems on the config file, at the key or at the document when the key is missing", async () => {
    const text = json({ naming: {}, bogus: 1 })
    stub.disk.set("/ws/token-atlas.lint.json", text)
    register()
    await waitFor(
      () =>
        published("token-atlas-lint-config", "/ws/token-atlas.lint.json") !==
        undefined,
      "the config's problems",
    )
    const diags = published(
      "token-atlas-lint-config",
      "/ws/token-atlas.lint.json",
    )!
    expect(diags.map(d => [d.message, start(d), d.severity])).toEqual([
      [
        '"naming.case" must be one of kebab-case, camelCase, snake_case, PascalCase.',
        0,
        stub.DiagnosticSeverity.Error,
      ],
      [
        'Unknown key "bogus"; token-atlas.lint.json reads tiers, vocabularies, rampPaths, naming, contrastPairs and rules.',
        text.indexOf('"bogus"'),
        stub.DiagnosticSeverity.Error,
      ],
    ])
  })

  it("reports a config that is not JSON at its offset, and a root that is not an object on the root", async () => {
    stub.disk.set("/ws/token-atlas.lint.json", "{ bad")
    register()
    await waitFor(
      () =>
        published("token-atlas-lint-config", "/ws/token-atlas.lint.json") !==
        undefined,
      "the config's syntax error",
    )
    const [syntax] = published(
      "token-atlas-lint-config",
      "/ws/token-atlas.lint.json",
    )!
    expect(syntax.message).toMatch(/is not valid JSON/)
    expect(start(syntax)).toBe(2)

    // A write re-reads it everywhere.
    stub.disk.set("/ws/token-atlas.lint.json", "[1]")
    // The open buffer from the first read speaks for the file; close it.
    const open = stub.workspace.textDocuments.find(
      d => d.uri.path === "/ws/token-atlas.lint.json",
    )!
    stub.workspace.textDocuments.splice(
      stub.workspace.textDocuments.indexOf(open),
      1,
    )
    stub.emit("watcher.change", stub.Uri.file("/ws/token-atlas.lint.json"))
    await waitFor(
      () =>
        published("token-atlas-lint-config", "/ws/token-atlas.lint.json")?.[0]
          ?.message === "token-atlas.lint.json must be a JSON object.",
      "the re-read config",
    )
    expect(
      start(
        published("token-atlas-lint-config", "/ws/token-atlas.lint.json")![0],
      ),
    ).toBe(0)
  })

  it("publishes nothing for a workspace with no folders", async () => {
    stub.workspace.workspaceFolders = undefined
    register()
    await settle()
    expect(stub.collections.get("token-atlas-lint-config")!.size).toBe(0)
  })
})

describe("path collisions", () => {
  const color = (hex: string) => ({ $type: "color", $value: hex })

  it("reports each losing file's definition, naming the winner, as information by default", async () => {
    stub.disk.set(
      "/ws/a.json",
      json({ x: color("#000000"), y: color("#000000") }),
    )
    const loser = json({ x: color("#111111"), y: color("#111111") })
    stub.disk.set("/ws/b.json", loser)
    register()
    await waitFor(
      () => published("token-atlas-collisions", "/ws/b.json") !== undefined,
      "the collisions",
    )
    const diags = published("token-atlas-collisions", "/ws/b.json")!
    expect(diags.map(d => [d.message, d.severity, start(d)])).toEqual([
      [
        '"x" is also defined in a.json, whose definition wins for files that reference it; this one is only used inside b.json.',
        stub.DiagnosticSeverity.Information,
        loser.indexOf('"x"'),
      ],
      [
        '"y" is also defined in a.json, whose definition wins for files that reference it; this one is only used inside b.json.',
        stub.DiagnosticSeverity.Information,
        loser.indexOf('"y"'),
      ],
    ])
    expect(published("token-atlas-collisions", "/ws/a.json")).toBeUndefined()
  })

  it("is a warning when raised, cleared when off, and at the document start for a name it cannot find a key for", async () => {
    stub.settings.global.pathCollisions = "warning"
    stub.disk.set("/ws/a.json", json({ "d.e": color("#000000") }))
    stub.disk.set("/ws/b.json", json({ "d.e": color("#111111") }))
    register()
    await waitFor(
      () => published("token-atlas-collisions", "/ws/b.json") !== undefined,
      "the collision",
    )
    const [d] = published("token-atlas-collisions", "/ws/b.json")!
    expect(d.severity).toBe(stub.DiagnosticSeverity.Warning)
    expect(start(d)).toBe(0)

    stub.settings.global.pathCollisions = "off"
    stub.emit("onDidChangeConfiguration", {
      affectsConfiguration: (s: string) => s === "tokenAtlas",
    })
    await waitFor(
      () => stub.collections.get("token-atlas-collisions")!.size === 0,
      "the collisions cleared",
    )
  })

  it("exempts a path the active editor's document defines, and rechecks when the active editor changes", async () => {
    stub.disk.set("/ws/a.json", json({ x: color("#000000") }))
    stub.disk.set("/ws/b.json", json({ x: color("#111111") }))
    register()
    await waitFor(
      () => published("token-atlas-collisions", "/ws/b.json") !== undefined,
      "the collision",
    )
    const active = stub.openDocument("/ws/b.json", stub.disk.get("/ws/b.json")!)
    setEditor({ document: active.doc })
    stub.emit("onDidChangeActiveTextEditor", {})
    await waitFor(
      () => published("token-atlas-collisions", "/ws/b.json") === undefined,
      "the active document's path exempted",
    )

    // A document that is not tokens exempts nothing.
    setEditor({ document: stub.openDocument("/ws/n.md", "x", "markdown").doc })
    stub.emit("onDidChangeActiveTextEditor", {})
    await waitFor(
      () => published("token-atlas-collisions", "/ws/b.json") !== undefined,
      "the collision back",
    )
  })

  it("does not report a path shared only by one resolver modifier's contexts", async () => {
    stub.disk.set("/ws/light.json", json({ bg: color("#ffffff") }))
    stub.disk.set("/ws/dark.json", json({ bg: color("#000000") }))
    stub.disk.set(
      "/ws/theme.resolver.json",
      json({
        version: "2025.10",
        modifiers: {
          theme: {
            contexts: {
              light: [{ $ref: "light.json" }],
              dark: [{ $ref: "dark.json" }],
            },
          },
        },
        resolutionOrder: [{ $ref: "#/modifiers/theme" }],
      }),
    )
    // A resolver too broken to read names no alternatives.
    stub.disk.set("/ws/broken.resolver.json", '{"resolutionOrder": [}')
    register()
    await settle()
    await sleep(50)
    expect(stub.collections.get("token-atlas-collisions")!.size).toBe(0)
  })
})

describe("unused tokens", () => {
  it("hints each open token no reference or code use reaches, as a hint unless information is asked for", async () => {
    stub.settings.global.unusedTokens = "hint"
    stub.disk.set(
      "/ws/site.scss",
      ".a { color: var(--c); }\n:root { --d: 1; }\n",
    )
    stub.disk.set(
      "/ws/theme.resolver.json",
      json({
        version: "2025.10",
        sets: { s: { sources: [{ e: { $type: "number", $value: "{f}" } }] } },
        resolutionOrder: [{ $ref: "#/sets/s" }],
      }),
    )
    // A token file on disk whose references count too.
    stub.disk.set(
      "/ws/other.json",
      json({ z: { $type: "number", $value: "{grp.k}" } }),
    )
    register()
    const text = json({
      a: { $type: "number", $value: 1 },
      b: { $type: "number", $value: "{a}" },
      c: { $type: "number", $value: 1 },
      d: { $type: "number", $value: 1 },
      f: { $type: "number", $value: 1 },
      grp: { $type: "number", k: { $value: 1 }, m: { $value: 1 } },
    }).replace(
      /}$/,
      // Duplicate keys: the parse keeps the last `x`, the tree finds the first.
      ', "x": {"$type": "number"}, "x": {"$type": "number", "k": {"$value": 1}}}',
    )
    stub.openDocument("/ws/t.json", text)
    await waitFor(
      () => (published("token-atlas-unused", "/ws/t.json")?.length ?? 0) > 0,
      "the unused hints",
    )
    const diags = published("token-atlas-unused", "/ws/t.json")!
    expect(diags.map(d => [d.message, d.severity, start(d)])).toEqual([
      [
        '"b" is not referenced by any token or used in any code file.',
        stub.DiagnosticSeverity.Hint,
        text.indexOf('"b"'),
      ],
      [
        '"d" is not referenced by any token or used in any code file.',
        stub.DiagnosticSeverity.Hint,
        text.indexOf('"d"'),
      ],
      [
        '"grp.m" is not referenced by any token or used in any code file.',
        stub.DiagnosticSeverity.Hint,
        text.indexOf('"m"'),
      ],
      [
        '"x.k" is not referenced by any token or used in any code file.',
        stub.DiagnosticSeverity.Hint,
        0,
      ],
    ])
    expect(diags[0].code).toBe("unused-token")
    expect(diags[0].tags).toEqual([stub.DiagnosticTag.Unnecessary])

    stub.settings.global.unusedTokens = "information"
    stub.emit("onDidChangeConfiguration", {
      affectsConfiguration: (s: string) => s === "tokenAtlas",
    })
    await waitFor(
      () =>
        published("token-atlas-unused", "/ws/t.json")?.[0]?.severity ===
        stub.DiagnosticSeverity.Information,
      "the hints raised to information",
    )
  })

  it("counts a file outside the workspace for itself only, and the workspace not at all for it (#174)", async () => {
    stub.settings.global.unusedTokens = "hint"
    stub.disk.set("/ws/site.scss", ".a { color: var(--c); }\n")
    register()
    const uses = (value: string) =>
      json({
        c: { $type: "number", $value: 1 },
        own: { $type: "number", $value: 1 },
        user: { $type: "number", $value: value },
      })
    stub.openDocument("/ws/t.json", uses("{c}"))
    stub.openDocument("/elsewhere/example.json", uses("{own}"))
    const hinted = (path: string) =>
      published("token-atlas-unused", path)?.map(d => d.message.split('"')[1])
    await waitFor(() => !!hinted("/elsewhere/example.json"), "the hints")
    expect(hinted("/ws/t.json")).toEqual(["own", "user"])
    expect(hinted("/elsewhere/example.json")).toEqual(["c", "user"])
  })

  it("refreshes once a code file changes while the hint is on, and not while it is off", async () => {
    stub.settings.global.unusedTokens = "hint"
    stub.disk.set("/ws/site.scss", ".a {}\n")
    register()
    stub.openDocument("/ws/t.json", json({ c: { $type: "number", $value: 1 } }))
    await waitFor(
      () => (published("token-atlas-unused", "/ws/t.json")?.length ?? 0) > 0,
      "c hinted as unused",
    )
    const code = stub.openDocument("/ws/site.scss", ".a {}\n", "scss")
    code.edit(".a { color: var(--c); }\n")
    await waitFor(
      () => published("token-atlas-unused", "/ws/t.json")?.length === 0,
      "c used once the code changed",
    )

    stub.settings.global.unusedTokens = "off"
    const clear = vi.spyOn(stub.workspace, "findFiles")
    code.edit(".a {}\n")
    await sleep(300)
    expect(clear).not.toHaveBeenCalled()
    clear.mockRestore()
  })
})

describe("refresh triggers", () => {
  it("rechecks every open document once typing in a token file pauses", async () => {
    register()
    const editor = stub.openDocument(
      "/ws/t.json",
      json({ a: { $type: "number", $value: 1 } }),
    )
    await settle()
    expect(published("token-atlas", "/ws/t.json")).toEqual([])
    editor.edit(json({ a: { $type: "number", $value: "{gone}" } }))
    await waitFor(
      () => published("token-atlas", "/ws/t.json")?.length === 1,
      "the recheck",
    )
  })

  it("ignores a configuration change outside tokenAtlas", async () => {
    register()
    await settle()
    await sleep(300)
    const read = vi.spyOn(stub.workspace, "getConfiguration")
    stub.emit("onDidChangeConfiguration", {
      affectsConfiguration: () => false,
    })
    await settle()
    expect(read).not.toHaveBeenCalled()
    read.mockRestore()
  })

  it("stops every pending timer when disposed", async () => {
    stub.settings.global.unusedTokens = "hint"
    register()
    const editor = stub.openDocument(
      "/ws/t.json",
      json({ a: { $type: "number", $value: 1 } }),
    )
    const code = stub.openDocument("/ws/site.scss", ".a {}\n", "scss")
    await settle()
    editor.edit(json({ a: { $type: "number", $value: "{gone}" } }))
    code.edit(".a { color: red; }\n")
    for (const d of context.subscriptions) d.dispose()
    context.subscriptions = []
    const before = published("token-atlas", "/ws/t.json")
    await sleep(300)
    expect(published("token-atlas", "/ws/t.json")).toBe(before)
  })
})
