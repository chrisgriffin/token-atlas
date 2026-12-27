/**
 * The token JSON language features (`src/host/languageFeatures.ts`), run as
 * VS Code runs them: completion, hover, go-to-definition, find references,
 * the outline, Go to Symbol in Workspace and the `= value` inlay hints, each
 * content-gated to token documents and local-first over the workspace index.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("vscode", () => import("./vscode-stub"))

import * as stub from "./vscode-stub"
import {
  buildTokenHover,
  registerLanguageFeatures,
} from "../../src/host/languageFeatures"
import { registerCodeUsageInvalidation } from "../../src/host/codeUsages"
import {
  buildWorkspaceIndex,
  invalidateWorkspaceIndex,
  setActiveSet,
  TOKEN_SELECTOR,
} from "../../src/host/workspaceIndex"
import { ALL_TYPES } from "../../src/core"
import { COLOR_SPACES } from "../../src/core/color"

const BASE = "/ws/base.tokens.json"
const BASE_TEXT = JSON.stringify({
  color: {
    $type: "color",
    ink: { $value: "#000000", $description: "Ink" },
    paper: { $value: "#ffffff", $deprecated: "Use ink" },
    cyc1: { $value: "{color.cyc2}" },
    cyc2: { $value: "{color.cyc1}" },
  },
  size: { $type: "dimension", sm: { $value: { value: 4, unit: "px" } } },
  button: { $type: "color", bg: { $value: "{color.ink}" } },
  plainnum: { $value: 3 },
  same: { $extends: "{color}" },
})
const THEME = "/ws/theme.tokens.json"
const THEME_TEXT = JSON.stringify({
  theme: {
    $type: "color",
    fg: { $value: "{color.ink}" },
    bg: { $value: "{theme.fg}" },
    missing: { $value: "{nope}" },
    useDanger: { $value: "{danger.bg}" },
  },
  untyped: { alias: { $value: "{size.sm}" } },
  shadow: {
    $type: "shadow",
    $value: {
      color: "{color.ink}",
      offsetX: "{plainnum}",
      offsetY: { value: 1, unit: "px" },
      blur: { value: 2, unit: "px" },
      spread: { value: 0, unit: "px" },
    },
  },
  count: { $type: "number", $value: "{plainnum}" },
  danger: { $extends: "{button}" },
  ghost: { $extends: "{nowhere}" },
  list: [1, 2],
})
const RESOLVER = "/ws/app.resolver.json"
const RESOLVER_TEXT = JSON.stringify({
  version: "2025.10",
  sets: {
    local: {
      sources: [{ brand: { $type: "color", c: { $value: "{color.ink}" } } }],
    },
  },
  resolutionOrder: [{ $ref: "#/sets/local" }],
})
const CSS = "/ws/app.scss"
const CSS_TEXT = "a { color: var(--color-ink); }"

const live = { isCancellationRequested: false }
const cancelled = { isCancellationRequested: true }
/** Not cancelled for the first `n` asks, cancelled from then on. */
const cancelAfter = (n: number) => {
  let asked = 0
  return {
    get isCancellationRequested() {
      return asked++ >= n
    },
  }
}

type Fn = (...args: unknown[]) => Promise<unknown> | unknown
const provider = (kind: string) =>
  stub.providers.find(p => p.kind === kind)!.provider as Record<string, Fn>
/** The position `delta` characters into the first `needle` of `doc`. */
const at = (doc: stub.StubDocument, needle: string, delta = 1) => {
  const i = doc.getText().indexOf(needle)
  if (i < 0) throw new Error(`no ${needle}`)
  return new stub.Position(0, i + delta)
}
const open = (path: string, text: string, languageId = "json") =>
  stub.openDocument(path, text, languageId).doc
const startOf = (loc: stub.Location) =>
  (loc.range.start as stub.Position).character

let subscriptions: Array<{ dispose(): unknown }>
beforeEach(() => {
  stub.reset()
  setActiveSet([])
  stub.disk.set(BASE, BASE_TEXT)
  stub.disk.set(THEME, THEME_TEXT)
  stub.disk.set(RESOLVER, RESOLVER_TEXT)
  stub.disk.set(CSS, CSS_TEXT)
  invalidateWorkspaceIndex()
  subscriptions = []
  registerCodeUsageInvalidation({ subscriptions } as never)
  stub.emit("onDidChangeWorkspaceFolders") // forget an earlier test's code files
  registerLanguageFeatures({ subscriptions } as never)
})
afterEach(() => {
  for (const s of subscriptions) s.dispose()
  setActiveSet([])
  vi.restoreAllMocks()
  Object.assign(stub.window, { activeTextEditor: undefined })
})

describe("registration", () => {
  it("registers every provider for token documents", () => {
    expect(stub.providers.map(p => [p.kind, p.selector])).toEqual([
      ["completion", TOKEN_SELECTOR],
      ["hover", TOKEN_SELECTOR],
      ["definition", TOKEN_SELECTOR],
      ["references", TOKEN_SELECTOR],
      ["documentSymbols", TOKEN_SELECTOR],
      ["workspaceSymbols", undefined],
      ["inlayHints", TOKEN_SELECTOR],
    ])
    expect(stub.providers[0].triggers).toEqual(["{", ".", '"'])
  })
})

// ---------------------------------------------------------------- completion
describe("completion", () => {
  type Item = stub.CompletionItem & {
    label: { label: string; description: string }
  }
  const complete = (
    doc: stub.StubDocument,
    position: stub.Position,
    cancel: unknown = live,
  ) =>
    provider("completion").provideCompletionItems(
      doc,
      position,
      cancel,
    ) as Promise<Item[] | undefined>

  it("does nothing in a document that is not tokens", async () => {
    const doc = open("/ws/package.json", '{"name":"x"}')
    expect(await complete(doc, at(doc, "x"))).toBeUndefined()
  })

  it("offers every type for $type, and every color space for colorSpace", async () => {
    const doc = open(
      "/ws/edit.tokens.json",
      '{"a":{"$type":"c"},"b":{"$type":"color","$value":{"colorSpace":"s"}}}',
    )
    const types = (await complete(doc, at(doc, '"c"')))!
    expect(types.map(i => i.label)).toEqual(ALL_TYPES)
    expect(types[0].kind).toBe(stub.CompletionItemKind.EnumMember)
    const spaces = (await complete(doc, at(doc, '"s"')))!
    expect(spaces.map(i => i.label)).toEqual(COLOR_SPACES)
  })

  it("offers nothing on a key", async () => {
    const doc = open("/ws/edit.tokens.json", '{"a":{"$type":"color"}}')
    expect(await complete(doc, at(doc, '"a"'))).toBeUndefined()
  })

  it("offers aliases of the expected type inside a $value string", async () => {
    const text =
      '{"x":{"$type":"color","$value":"{"},"own":{"$type":"color","$value":"#123456"}}'
    const doc = open("/ws/edit.tokens.json", text)
    const position = at(doc, '"{"', 2)
    const items = (await complete(doc, position))!
    const byLabel = (l: string) => items.find(i => i.label.label === l)!
    expect(items.map(i => i.label.label)).not.toContain("x")
    expect(items.map(i => i.label.label)).not.toContain("size.sm")

    const own = byLabel("own")
    expect(own.label.description).toBe("color")
    expect(own.kind).toBe(stub.CompletionItemKind.Color)
    expect(own.documentation).toBe("#123456")
    expect(own.insertText).toBe("{own}")
    expect(own.filterText).toBe("{own}")
    expect(own.sortText).toBe("0own")
    const valueStart = text.indexOf('"{"') + 1
    expect(own.range).toEqual(
      new stub.Range(
        new stub.Position(0, valueStart),
        new stub.Position(0, valueStart + 1),
      ),
    )

    const ink = byLabel("color.ink")
    expect(ink.label.description).toBe("color · base.tokens.json")
    expect(ink.sortText).toBe("1color.ink")
    expect(ink.detail).toBe("#000000")
    expect(ink.tags).toBeUndefined()
    expect(byLabel("color.paper").tags).toEqual([
      stub.CompletionItemTag.Deprecated,
    ])
    // An alias that resolves nowhere: no swatch.
    const missing = byLabel("theme.missing")
    expect(missing.kind).toBe(stub.CompletionItemKind.Reference)
    expect(missing.documentation).toBeUndefined()
  })

  it("quotes the alias where no string is open yet", async () => {
    const text = '{"x":{"$type":"color","$value": }}'
    const doc = open("/ws/edit.tokens.json", text)
    const items = (await complete(doc, at(doc, ": }", 2)))!
    const ink = items.find(i => i.label.label === "color.ink")!
    expect(ink.insertText).toBe('"{color.ink}"')
    expect(ink.range).toBeUndefined()
  })

  it.each([
    ["an empty string", '{"$ref":""}', '""'],
    ["a partly typed pointer", '{"$ref":"#/col"}', '"#/col"'],
    ["a typed {", '{"$ref":"{"}', '"{"'],
    ["no string yet", '{"$ref": }', ": }"],
    ["a part of a composite", '{"color":{"$ref":""}}', '""'],
  ])(
    "offers no curly reference in a $ref: %s (#200)",
    async (_, value, needle) => {
      const doc = open(
        "/ws/edit.tokens.json",
        `{"x":{"$type":"color","$value":${value}}}`,
      )
      expect(await complete(doc, at(doc, needle))).toBeUndefined()
    },
  )

  it("offers no curly reference in a $ref: a mode's value (#200)", async () => {
    const doc = open(
      "/ws/edit.tokens.json",
      '{"x":{"$type":"color","$value":"#000000","$extensions":{"mode":{"dark":{"$ref":""}}}}}',
    )
    expect(await complete(doc, at(doc, '""'))).toBeUndefined()
  })

  it("still offers aliases in an empty string beside a $ref (#200)", async () => {
    const doc = open(
      "/ws/edit.tokens.json",
      '{"x":{"$type":"border","$value":{"width":{"$ref":"#/size/sm"},"color":""}}}',
    )
    const items = (await complete(doc, at(doc, '""')))!
    expect(items.map(i => i.insertText)).toContain("{color.ink}")
  })

  it("counts this document's own tokens as its own", async () => {
    const doc = open(BASE, BASE_TEXT)
    const items = (await complete(doc, at(doc, '"{color.ink}"', 2)))!
    const ink = items.find(i => i.label.label === "color.ink")!
    expect(ink.label.description).toBe("color")
    expect(ink.sortText).toBe("0color.ink")
  })

  it("offers nothing when cancelled", async () => {
    const doc = open(
      "/ws/edit.tokens.json",
      '{"x":{"$type":"color","$value":"{"}}',
    )
    expect(await complete(doc, at(doc, '"{"', 2), cancelled)).toBeUndefined()
  })

  it.each([
    ["a dimension's unit", "dimension", '{"value":1,"unit":""}'],
    ["a unit with no string yet", "dimension", '{"value":1,"unit": }'],
    ["a dimension's value", "dimension", '{"value":"","unit":"px"}'],
    ["a duration's unit", "duration", '{"value":1,"unit":""}'],
    ["a color's hex", "color", '{"components":[0,0,0],"hex":""}'],
    ["a color's component", "color", '{"components":["",0,0]}'],
    ["a color's alpha", "color", '{"components":[0,0,0],"alpha":""}'],
    ["a cubicBezier's number", "cubicBezier", '["",0,0,1]'],
    ["a part's unit", "border", '{"width":{"value":1,"unit":""}}'],
    ["a part's number", "transition", '{"timingFunction":["",0,0,1]}'],
  ])(
    "offers nothing where no reference can go: %s (#202)",
    async (_, type, value) => {
      const doc = open(
        "/ws/edit.tokens.json",
        `{"x":{"$type":"${type}","$value":${value}},"ease":{"$type":"cubicBezier","$value":[0,0,1,1]}}`,
      )
      const spot = value.includes('""') ? '""' : ": }"
      expect(await complete(doc, at(doc, spot))).toBeUndefined()
    },
  )

  it.each([
    [
      "a mode's unit",
      '"$type":"dimension","$value":{"value":1,"unit":"px"}',
      '{"value":1,"unit":""}',
    ],
    ["an alias's number in a mode", '"$value":"{ease}"', '["",0,0,1]'],
  ])(
    "offers nothing where no reference can go: %s (#202)",
    async (_, value, mode) => {
      const doc = open(
        "/ws/edit.tokens.json",
        `{"x":{${value},"$extensions":{"mode":{"dense":${mode}}}},"ease":{"$type":"cubicBezier","$value":[0,0,1,1]}}`,
      )
      expect(await complete(doc, at(doc, '""'))).toBeUndefined()
    },
  )

  it.each([
    ["a whole value", "dimension", '""', "{size.sm}"],
    ["a composite's part", "border", '{"width":""}', "{size.sm}"],
    ["a dash array item", "strokeStyle", '{"dashArray":[""]}', "{size.sm}"],
    ["a font family item", "fontFamily", '[""]', "{font}"],
    ["a shadow in a list", "shadow", '[""]', "{drop}"],
    ["a whole easing part", "transition", '{"timingFunction":""}', "{ease}"],
  ])("still offers aliases in %s (#202)", async (_, type, value, alias) => {
    const doc = open(
      "/ws/edit.tokens.json",
      `{"x":{"$type":"${type}","$value":${value}},"ease":{"$type":"cubicBezier","$value":[0,0,1,1]},"font":{"$type":"fontFamily","$value":"Inter"},"drop":{"$type":"shadow","$value":[]}}`,
    )
    const items = (await complete(doc, at(doc, '""')))!
    expect(items.map(i => i.insertText)).toContain(alias)
  })
})

// --------------------------------------------------------------------- hover
describe("hover", () => {
  const hover = (
    doc: stub.StubDocument,
    p: stub.Position,
    cancel: unknown = live,
  ) =>
    provider("hover").provideHover(doc, p, cancel) as Promise<
      stub.Hover | undefined
    >
  const card = (h: stub.Hover | undefined) => h!.contents[0].value

  it("is quiet outside token documents and when cancelled", async () => {
    const pkg = open("/ws/package.json", '{"name":"x"}')
    expect(await hover(pkg, at(pkg, "name"))).toBeUndefined()
    const doc = open(BASE, BASE_TEXT)
    expect(await hover(doc, at(doc, '"ink"'), cancelled)).toBeUndefined()
  })

  it("shows the referenced token on a reference, with where it is defined", async () => {
    const doc = open(THEME, THEME_TEXT)
    const h = await hover(doc, at(doc, '"{color.ink}"', 3))
    const start = THEME_TEXT.indexOf('"{color.ink}"')
    expect(h!.range).toEqual(
      new stub.Range(
        new stub.Position(0, start),
        new stub.Position(0, start + '"{color.ink}"'.length),
      ),
    )
    expect(card(h)).toContain("color.ink")
    expect(card(h)).toContain("base.tokens.json")
    expect(h!.contents[0].supportHtml).toBe(true)
    expect(h!.contents[0].supportThemeIcons).toBe(true)
  })

  it("follows a local alias chain into the workspace", async () => {
    const doc = open(THEME, THEME_TEXT)
    const h = card(await hover(doc, at(doc, '"{theme.fg}"', 3)))
    expect(h).toContain("theme.fg")
    expect(h).toContain("color.ink")
  })

  it("is quiet on a reference that resolves nowhere", async () => {
    const doc = open(THEME, THEME_TEXT)
    expect(await hover(doc, at(doc, '"{nope}"', 3))).toBeUndefined()
  })

  it("shows the token whose key is under the cursor", async () => {
    const doc = open(BASE, BASE_TEXT)
    const h = await hover(doc, at(doc, '"ink"'))
    const start = BASE_TEXT.indexOf('"ink"')
    expect(h!.range).toEqual(
      new stub.Range(
        new stub.Position(0, start),
        new stub.Position(0, start + 5),
      ),
    )
    expect(card(h)).toContain("Ink")
    // Inside the token, on its $type-less parts too.
    expect(await hover(doc, at(doc, '"#000000"'))).toBeDefined()
  })

  it("shows a group's $root token, whose name starts with $ (#148)", async () => {
    const doc = open(
      "/ws/root.json",
      '{"gap":{"$root":{"$type":"number","$value":4}}}',
    )
    expect(card(await hover(doc, at(doc, '"$root"')))).toContain("gap.$root")
  })

  it("is quiet on a group key, and inside an array that is no token", async () => {
    const doc = open(THEME, THEME_TEXT)
    expect(await hover(doc, at(doc, '"theme"'))).toBeUndefined()
    expect(await hover(doc, at(doc, "[1,2]", 1))).toBeUndefined()
  })

  it("types an untyped alias by what it resolves to", async () => {
    const doc = open(THEME, THEME_TEXT)
    expect(card(await hover(doc, at(doc, '"alias"')))).toContain("dimension")
  })

  it("leaves a cycle unresolved", async () => {
    const doc = open(BASE, BASE_TEXT)
    expect(card(await hover(doc, at(doc, '"cyc1"')))).toContain("color.cyc2")
  })

  it("resolves the references inside a composite value", async () => {
    const doc = open(THEME, THEME_TEXT)
    expect(card(await hover(doc, at(doc, '"shadow"')))).toContain("#000000")
  })

  it("hovers a set the active theme disables, without resolving into it", async () => {
    setActiveSet([`${stub.Uri.file(THEME).toString()}#untyped`])
    const doc = open(THEME, THEME_TEXT)
    expect(card(await hover(doc, at(doc, '"fg"')))).toContain("theme.fg")
    expect(await hover(doc, at(doc, '"{theme.fg}"', 3))).toBeUndefined()
  })

  it("reads the root font size and contrast target from the settings", async () => {
    stub.settings.global.rootFontSize = 10
    stub.settings.global.contrastTarget = "AAA"
    const doc = open(BASE, BASE_TEXT)
    expect(card(await hover(doc, at(doc, '"sm"')))).toContain("10px root")
  })
})

describe("buildTokenHover", () => {
  it("links the defining file when no document is hovered", async () => {
    const ws = await buildWorkspaceIndex()
    const hit = ws.get("theme.fg")!
    const h = (await buildTokenHover(
      hit.token,
      new Map(),
      ws,
      undefined,
      undefined,
      hit.uri,
    )) as unknown as stub.Hover
    expect(h.contents[0].value).toContain("theme.tokens.json")
    expect(h.contents[0].value).toContain("base.tokens.json")
    expect(h.range).toBeUndefined()
  })
})

// ---------------------------------------------------------------- definition
describe("go to definition", () => {
  const define = (
    doc: stub.StubDocument,
    p: stub.Position,
    cancel: unknown = live,
  ) =>
    provider("definition").provideDefinition(doc, p, cancel) as Promise<
      stub.Location | undefined
    >

  it("finds nothing outside token documents, off a reference, or when cancelled", async () => {
    const pkg = open("/ws/package.json", '{"name":"{x}"}')
    expect(await define(pkg, at(pkg, "{x}"))).toBeUndefined()
    const doc = open(THEME, THEME_TEXT)
    expect(await define(doc, at(doc, '"fg"'))).toBeUndefined()
    expect(
      await define(doc, at(doc, '"{color.ink}"', 3), cancelled),
    ).toBeUndefined()
  })

  it("goes to a local token's key", async () => {
    const doc = open(THEME, THEME_TEXT)
    const loc = (await define(doc, at(doc, '"{theme.fg}"', 3)))!
    expect(loc.uri.path).toBe(THEME)
    expect(startOf(loc)).toBe(THEME_TEXT.indexOf('"fg"'))
  })

  it("goes to the token a local $extends copy came from", async () => {
    const doc = open(THEME, THEME_TEXT)
    const loc = (await define(doc, at(doc, '"{danger.bg}"', 3)))!
    expect(loc.uri.path).toBe(BASE)
    expect(startOf(loc)).toBe(BASE_TEXT.indexOf('"bg"'))
  })

  it("goes to a workspace token in its own file", async () => {
    const doc = open("/ws/edit.tokens.json", '{"x":{"$value":"{color.ink}"}}')
    const loc = (await define(doc, at(doc, '"{color.ink}"', 3)))!
    expect(loc.uri.path).toBe(BASE)
    expect(startOf(loc)).toBe(BASE_TEXT.indexOf('"ink"'))
  })

  it("goes to the group an $extends names, here or in another file", async () => {
    const base = open(BASE, BASE_TEXT)
    const here = (await define(base, at(base, '"{color}"', 3)))!
    expect(here.uri.path).toBe(BASE)
    expect(startOf(here)).toBe(BASE_TEXT.indexOf('"color"'))

    const theme = open(THEME, THEME_TEXT)
    const there = (await define(theme, at(theme, '"{button}"', 3)))!
    expect(there.uri.path).toBe(BASE)
    expect(startOf(there)).toBe(BASE_TEXT.indexOf('"button"'))
  })

  it("finds nothing for an $extends that names no group", async () => {
    const doc = open(THEME, THEME_TEXT)
    expect(await define(doc, at(doc, '"{nowhere}"', 3))).toBeUndefined()
  })

  it("finds nothing when the group's file no longer has it", async () => {
    const doc = open(THEME, THEME_TEXT)
    await buildWorkspaceIndex()
    // The base file open with unsaved text that dropped the group.
    open(BASE, "{}")
    expect(await define(doc, at(doc, '"{button}"', 3))).toBeUndefined()
  })

  it("goes into a resolver's inline source for a group it holds", async () => {
    const resolverUri = stub.Uri.file(RESOLVER).toString()
    setActiveSet([`${resolverUri}#/sets/local/sources/0`], true)
    const doc = open("/ws/edit.tokens.json", '{"x":{"$extends":"{brand}"}}')
    const loc = (await define(doc, at(doc, '"{brand}"', 3)))!
    expect(loc.uri.path).toBe(RESOLVER)
    expect(startOf(loc)).toBe(RESOLVER_TEXT.indexOf('"brand"'))
  })
})

// ---------------------------------------------------------------- references
describe("find references", () => {
  const refs = (
    doc: stub.StubDocument,
    p: stub.Position,
    cancel: unknown = live,
  ) =>
    provider("references").provideReferences(
      doc,
      p,
      { includeDeclaration: true },
      cancel,
    ) as Promise<stub.Location[] | undefined>
  const where = (locations: stub.Location[]) =>
    locations.map(l => `${l.uri.path}@${startOf(l)}`)

  it("finds nothing outside tokens, or off a token", async () => {
    const pkg = open("/ws/package.json", '{"name":"x"}')
    expect(await refs(pkg, at(pkg, "name"))).toBeUndefined()
    const doc = open(BASE, BASE_TEXT)
    expect(await refs(doc, at(doc, '"color"'))).toBeUndefined()
  })

  it("finds every use: this file, other token files, resolver sources and code", async () => {
    const doc = open(BASE, BASE_TEXT)
    const found = (await refs(doc, at(doc, '"ink"')))!
    const resolverText = RESOLVER_TEXT
    expect(where(found)).toEqual([
      `${BASE}@${BASE_TEXT.indexOf('"bg"')}`,
      `${THEME}@${THEME_TEXT.indexOf('"fg"')}`,
      `${THEME}@${THEME_TEXT.indexOf('"shadow"')}`,
      `${RESOLVER}@${resolverText.indexOf('"c"')}`,
      `${CSS}@${CSS_TEXT.indexOf("--color-ink")}`,
    ])
  })

  it("works from a token written inline in a resolver", async () => {
    const doc = open(RESOLVER, RESOLVER_TEXT)
    const found = (await refs(doc, at(doc, '"c"')))!
    expect(found).toEqual([])
  })

  it("skips a use it cannot place: a key repeated, the first without it", async () => {
    // JSON keeps the last "g"; the key lookup finds the first.
    stub.disk.set(
      "/ws/dup.tokens.json",
      '{"g":{"u":1},"g":{"t":{"$value":"{color.ink}"}}}',
    )
    invalidateWorkspaceIndex()
    const doc = open(BASE, BASE_TEXT)
    const found = (await refs(doc, at(doc, '"ink"')))!
    expect(found.map(l => l.uri.path)).not.toContain("/ws/dup.tokens.json")
    expect(found).toHaveLength(5)
  })

  it("skips files that cannot be opened", async () => {
    const doc = open(BASE, BASE_TEXT)
    await buildWorkspaceIndex()
    stub.disk.delete(THEME)
    stub.disk.delete(RESOLVER)
    const found = (await refs(doc, at(doc, '"ink"')))!
    expect(found.map(l => l.uri.path)).toEqual([BASE, CSS])
  })

  it("stops when cancelled, in the token files or the resolvers", async () => {
    const doc = open(BASE, BASE_TEXT)
    expect(await refs(doc, at(doc, '"ink"'), cancelled)).toBeUndefined()
    // Asked once per other token file (theme), then per resolver.
    expect(await refs(doc, at(doc, '"ink"'), cancelAfter(1))).toBeUndefined()
    expect(await refs(doc, at(doc, '"ink"'), cancelAfter(2))).toBeUndefined()
  })
})

// ------------------------------------------------------------- doc symbols
describe("the outline", () => {
  const symbols = (doc: stub.StubDocument) =>
    provider("documentSymbols").provideDocumentSymbols(
      doc,
    ) as stub.DocumentSymbol[]

  it("lists groups and tokens, colors as variables", () => {
    const doc = open(BASE, BASE_TEXT)
    const list = symbols(doc)
    expect(list.map(s => s.name)).toEqual([
      "color",
      "size",
      "button",
      "plainnum",
      "same",
    ])
    const color = list[0]
    expect(color.kind).toBe(stub.SymbolKind.Namespace)
    expect(color.detail).toBe("group")
    const start = BASE_TEXT.indexOf('"color"')
    expect(color.selectionRange).toEqual(
      new stub.Range(
        new stub.Position(0, start),
        new stub.Position(0, start + 7),
      ),
    )
    expect(color.children.map(s => [s.name, s.kind, s.detail])).toEqual([
      ["ink", stub.SymbolKind.Variable, "color"],
      ["paper", stub.SymbolKind.Variable, "color"],
      ["cyc1", stub.SymbolKind.Variable, "color"],
      ["cyc2", stub.SymbolKind.Variable, "color"],
    ])
    expect(list[1].children[0].kind).toBe(stub.SymbolKind.Field)
    expect(list[3].detail).toBe("")
  })

  it("leaves out a token it cannot place: a key repeated, the first without it", () => {
    const doc = open(
      "/ws/dup.tokens.json",
      '{"g":{"u":1},"g":{"t":{"$value":1}}}',
    )
    const [g] = symbols(doc)
    expect(g.name).toBe("g")
    expect(g.children).toEqual([])
  })

  it("is empty outside token documents and for an empty file", () => {
    expect(symbols(open("/ws/package.json", '{"name":"x"}'))).toEqual([])
    expect(symbols(open("/ws/new.tokens.json", ""))).toEqual([])
  })
})

// ------------------------------------------------------- workspace symbols
describe("Go to Symbol in Workspace", () => {
  const search = (query: string, cancel: unknown = live) =>
    provider("workspaceSymbols").provideWorkspaceSymbols(
      query,
      cancel,
    ) as Promise<stub.SymbolInformation[]>

  it("lists matching tokens at their keys, not $extends copies", async () => {
    const found = await search("bg")
    expect(
      found.map(s => [s.name, s.kind, s.containerName, startOf(s.location)]),
    ).toEqual([
      [
        "button.bg",
        stub.SymbolKind.Variable,
        "base.tokens.json",
        BASE_TEXT.indexOf('"bg"'),
      ],
      [
        "theme.bg",
        stub.SymbolKind.Variable,
        "theme.tokens.json",
        THEME_TEXT.indexOf('"bg"'),
      ],
    ])
    expect((await search("sm"))[0].kind).toBe(stub.SymbolKind.Field)
    // Two from one file, one open of it.
    expect((await search("cyc")).map(s => s.name)).toEqual([
      "color.cyc1",
      "color.cyc2",
    ])
  })

  it("prefers the open token document's own tokens", async () => {
    const doc = open("/ws/edit.tokens.json", '{"button":{"bg":{"$value":1}}}')
    Object.assign(stub.window, { activeTextEditor: { document: doc } })
    const found = await search("button.bg")
    expect(found.map(s => s.location.uri.path)).toEqual([
      "/ws/edit.tokens.json",
    ])
  })

  it("ignores an active editor that is not tokens", async () => {
    const doc = open("/ws/app.ts", "x", "typescript")
    Object.assign(stub.window, { activeTextEditor: { document: doc } })
    expect((await search("button.bg")).map(s => s.name)).toEqual(["button.bg"])
  })

  it("lands at the start of a file whose text no longer has the token", async () => {
    await buildWorkspaceIndex()
    open(BASE, "")
    open(THEME, "{}")
    const found = await search("bg")
    expect(found.map(s => s.location.range)).toEqual([
      new stub.Range(0, 0, 0, 0),
      new stub.Range(0, 0, 0, 0),
    ])
  })

  it("skips a file that cannot be opened, and stops when cancelled", async () => {
    await buildWorkspaceIndex()
    stub.disk.delete(BASE)
    expect((await search("bg")).map(s => s.name)).toEqual(["theme.bg"])
    expect(await search("bg", cancelled)).toEqual([])
  })

  it("finds a token written inline in the active resolver", async () => {
    const resolverUri = stub.Uri.file(RESOLVER).toString()
    setActiveSet([`${resolverUri}#/sets/local/sources/0`], true)
    const found = await search("brand.c")
    expect(found.map(s => [s.name, startOf(s.location)])).toEqual([
      ["brand.c", RESOLVER_TEXT.indexOf('"c"')],
    ])
  })
})

// ------------------------------------------------------------- inlay hints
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
  const all = new stub.Range(
    new stub.Position(0, 0),
    new stub.Position(0, 9999),
  )
  const provide = (
    doc: stub.StubDocument,
    range = all,
    cancel: unknown = live,
  ) => hints().provideInlayHints(doc, range, cancel)

  it("shows what each reference resolves to, typed, with the card on demand", async () => {
    const doc = open(THEME, THEME_TEXT)
    const list = await provide(doc)
    expect(list.map(h => h.label)).toEqual([
      "= #000000", // theme.fg
      "= #000000", // theme.bg, through theme.fg
      "= #000000", // useDanger → danger.bg
      "= 4px", // untyped.alias
      "= #000000", // shadow color
      "= 3", // shadow offsetX: an untyped token, in a sub-value
      "= 3", // count: an untyped token, typed by the alias
    ])
    const end = THEME_TEXT.indexOf('"{color.ink}"') + '"{color.ink}"'.length
    expect(list[0].position).toEqual(new stub.Position(0, end))
    expect(list[0].paddingLeft).toBe(true)
    expect(list[0].tooltip).toBeUndefined()
    // Defined elsewhere: the card links the file.
    const external = await hints().resolveInlayHint(list[0])
    expect((external.tooltip as stub.MarkdownString).value).toContain(
      "base.tokens.json",
    )
    // Defined here: no link.
    const local = await hints().resolveInlayHint(list[1])
    expect((local.tooltip as stub.MarkdownString).value).toContain("theme.fg")
    const foreign = new stub.InlayHint(new stub.Position(0, 0), "x")
    expect((await hints().resolveInlayHint(foreign)).tooltip).toBeUndefined()
  })

  it("only within the range asked for", async () => {
    const doc = open(THEME, THEME_TEXT)
    const cut = THEME_TEXT.indexOf('"bg"')
    const first = new stub.Range(
      new stub.Position(0, 0),
      new stub.Position(0, cut),
    )
    expect(await provide(doc, first)).toHaveLength(1)
    const later = new stub.Range(
      new stub.Position(0, cut),
      new stub.Position(0, 9999),
    )
    expect(await provide(doc, later)).toHaveLength(6)
  })

  it("reads each source written inline in a resolver", async () => {
    const doc = open(RESOLVER, RESOLVER_TEXT)
    const list = await provide(doc)
    expect(list.map(h => h.label)).toEqual(["= #000000"])
    const end = RESOLVER_TEXT.indexOf('"{color.ink}"') + 13
    expect(list[0].position).toEqual(new stub.Position(0, end))
  })

  it("resolves only against the active sets of the file", async () => {
    setActiveSet([
      `${stub.Uri.file(THEME).toString()}#theme`,
      stub.Uri.file(BASE).toString(),
    ])
    const doc = open(THEME, THEME_TEXT)
    const list = await provide(doc)
    // danger is off, so useDanger resolves nowhere.
    expect(list.map(h => h.label)).not.toContain(undefined)
    expect(list).toHaveLength(6)
  })

  it("none when off, outside tokens, for an empty file or when cancelled", async () => {
    const doc = open(THEME, THEME_TEXT)
    stub.settings.global.inlayHints = false
    expect(await provide(doc)).toEqual([])
    stub.settings.global.inlayHints = true
    expect(await provide(open("/ws/package.json", '{"a":"{b}"}'))).toEqual([])
    expect(await provide(open("/ws/new.tokens.json", ""))).toEqual([])
    expect(await provide(doc, all, cancelled)).toEqual([])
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
