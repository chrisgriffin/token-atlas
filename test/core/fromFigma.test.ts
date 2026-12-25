/**
 * A variable changed in Figma, and the bytes that change in the token file:
 * each kind of value in each form a file can have, each place a theme's value
 * can be, and each change that cannot be written.
 */
import { applyEdits } from "jsonc-parser"
import { describe, expect, it } from "vitest"
import {
  chooseSets,
  classify,
  editsByFile,
  figmaExport,
  fromFigma,
  ThemeSetError,
  type ThemeFile,
} from "../../src/core"

type Json = ReturnType<typeof JSON.parse>
type Files = Record<string, string | object>

const PACKAGE = "node_modules/@acme/tokens/t.json"

/** The files as written to Figma, `change`d there theme by theme, and brought back. */
function trip(
  files: Files,
  change: (variables: Json, theme: string) => void,
  { rootPx = 16, only }: { rootPx?: number; only?: string[] } = {},
) {
  const all: ThemeFile[] = Object.entries(files).map(([uri, text]) => ({
    uri,
    text: typeof text === "string" ? text : JSON.stringify(text),
  }))
  const own = all.filter(f => f.uri !== PACKAGE)
  const kind = (k: string) => own.filter(f => classify(f.uri, f.text) === k)
  const { sets } = chooseSets(
    {
      tokens: kind("tokens"),
      resolvers: kind("resolver"),
      packages: all.filter(f => f.uri === PACKAGE),
    },
    [],
    uri => own.find(f => f.uri === uri)?.text,
  )
  const exports = figmaExport(sets, rootPx)
    .files.filter(f => !only || only.includes(f.theme))
    .map(f => {
      const variables = JSON.parse(f.text)
      change(variables, f.theme)
      return { uri: f.name, text: JSON.stringify(variables) }
    })
  const back = fromFigma(
    exports,
    sets,
    uri => own.find(f => f.uri === uri),
    rootPx,
  )
  const edits = editsByFile(back)
  const after = Object.fromEntries(
    [...edits].map(([f, list]) => [f.uri, applyEdits(f.text, list)]),
  )
  return { ...back, edits, after }
}
/** The text of one token's value after its variable became `next`. */
function changed(token: string, next: object, rootPx?: number) {
  const before = `{ "t": ${token} }`
  const { after, changes, skipped } = trip(
    { "t.json": before },
    v => Object.assign(v.t, next),
    { rootPx },
  )
  expect(skipped).toEqual([])
  expect(changes).toHaveLength(1)
  return {
    text: after["t.json"].slice('{ "t": '.length, -" }".length),
    change: changes[0].change,
  }
}
const srgb = (...components: number[]) => ({
  $value: { colorSpace: "srgb", components, alpha: 1, hex: "#000000" },
})
const number = ($value: unknown) => ({ $type: "number", $value })

describe("a new value keeps the token's form", () => {
  it("changes only the channels and the hex of a color", () => {
    expect(
      changed(
        `{ "$type": "color", "$value": { "colorSpace": "srgb", "components": [1, 0, 0], "hex": "#ff0000" } }`,
        srgb(1, 0.5019608, 0),
      ),
    ).toEqual({
      text: `{ "$type": "color", "$value": { "colorSpace": "srgb", "components": [1, 0.502, 0], "hex": "#ff8000" } }`,
      change: "#ff0000 → #ff8000",
    })
  })

  it("adds an alpha to a color, and keeps one that became 1", () => {
    const faded = srgb(1, 0, 0)
    faded.$value.alpha = 0.25999999046325684
    expect(
      changed(
        `{ "$type": "color", "$value": { "colorSpace": "srgb", "components": [1, 0, 0] } }`,
        faded,
      ),
    ).toEqual({
      text: `{ "$type": "color", "$value": { "colorSpace": "srgb", "components": [1, 0, 0], "alpha": 0.26 } }`,
      change: "#ff0000 → #ff000042",
    })
    expect(
      changed(
        `{ "$type": "color", "$value": { "colorSpace": "srgb", "components": [1, 0, 0], "alpha": 0.5 } }`,
        srgb(1, 0, 0),
      ).text,
    ).toContain(`"alpha": 1`)
  })

  it("keeps the color space, and a color written as text", () => {
    expect(
      changed(
        `{ "$type": "color", "$value": { "colorSpace": "hsl", "components": [0, 100, 50] } }`,
        srgb(0, 1, 0),
      ).text,
    ).toBe(
      `{ "$type": "color", "$value": { "colorSpace": "hsl", "components": [120, 100, 50] } }`,
    )
    const oklch = changed(
      `{ "$type": "color", "$value": { "colorSpace": "oklch", "components": [0.5, 0.1, 250] } }`,
      srgb(1, 0, 0),
    ).text
    expect(oklch).toMatch(
      /"oklch", "components": \[0\.628, 0\.257\d, 29\.\d+\]/,
    )
    expect(
      changed(`{ "$type": "color", "$value": "#ff0000" }`, srgb(0, 0, 1)).text,
    ).toBe(`{ "$type": "color", "$value": "#0000ff" }`)
  })

  it("keeps rem and px, ms and s, and either written as text", () => {
    const size = (value: string, rootPx?: number) =>
      changed(
        `{ "$type": "dimension", "$value": ${value} }`,
        number(20),
        rootPx,
      )
    expect(size(`{ "value": 1, "unit": "rem" }`)).toEqual({
      text: `{ "$type": "dimension", "$value": { "value": 1.25, "unit": "rem" } }`,
      change: "16px → 20px",
    })
    expect(size(`{ "value": 1, "unit": "rem" }`, 10).text).toContain(
      `"value": 2,`,
    )
    expect(size(`{ "value": 4, "unit": "px" }`).text).toContain(`"value": 20,`)
    expect(size(`"4px"`).text).toBe(
      `{ "$type": "dimension", "$value": "20px" }`,
    )

    const time = (value: string, next: object) =>
      changed(`{ "$type": "duration", "$value": ${value} }`, next)
    expect(
      time(`{ "value": 100, "unit": "ms" }`, {
        $value: { value: 250, unit: "ms" },
      }),
    ).toEqual({
      text: `{ "$type": "duration", "$value": { "value": 250, "unit": "ms" } }`,
      change: "0.1s → 0.25s",
    })
    expect(time(`{ "value": 1, "unit": "s" }`, number(2)).text).toContain(
      `"value": 2, "unit": "s"`,
    )
  })

  it("keeps the rest of a font list", () => {
    const next = { $type: "string", $value: "Geist" }
    expect(
      changed(`{ "$type": "fontFamily", "$value": ["Inter", "Arial"] }`, next),
    ).toEqual({
      text: `{ "$type": "fontFamily", "$value": ["Geist", "Arial"] }`,
      change: '"Inter" → "Geist"',
    })
    expect(
      changed(`{ "$type": "fontFamily", "$value": "Inter" }`, next).text,
    ).toBe(`{ "$type": "fontFamily", "$value": "Geist" }`)
  })

  it("writes a number, a weight, a string and a boolean", () => {
    expect(changed(`{ "$type": "number", "$value": 1 }`, number(1.5))).toEqual({
      text: `{ "$type": "number", "$value": 1.5 }`,
      change: "1 → 1.5",
    })
    expect(
      changed(`{ "$type": "fontWeight", "$value": "bold" }`, number(600)).text,
    ).toBe(`{ "$type": "fontWeight", "$value": 600 }`)
    expect(
      changed(`{ "$type": "string", "$value": "Buy" }`, { $value: "Pay" }).text,
    ).toBe(`{ "$type": "string", "$value": "Pay" }`)
    expect(
      changed(`{ "$type": "boolean", "$value": true }`, { $value: 0 }).text,
    ).toBe(`{ "$type": "boolean", "$value": false }`)
  })
})

describe("aliases", () => {
  const files = (use: string): Files => ({
    "t.json": `{ "a": { "$type": "number", "$value": 1 }, "g": { "b": { "$type": "number", "$value": 2 } }, "use": ${use} }`,
  })
  const use = (token: string, next: object) => {
    const { after, changes, skipped } = trip(files(token), v => {
      Object.assign(v.use, next)
    })
    return {
      text: after["t.json"]?.split('"use": ')[1].slice(0, -2),
      change: changes[0]?.change,
      skipped,
    }
  }

  it("points an alias at another token, and makes one of a value", () => {
    expect(
      use(`{ "$type": "number", "$value": "{a}" }`, { $value: "{g.b}" }),
    ).toEqual({
      text: `{ "$type": "number", "$value": "{g.b}" }`,
      change: "{a} → {g.b}",
      skipped: [],
    })
    expect(
      use(`{ "$type": "number", "$value": 5 }`, { $value: "{g.b}" }).text,
    ).toBe(`{ "$type": "number", "$value": "{g.b}" }`)
  })

  it("writes the value of an alias unlinked in Figma, even the same one", () => {
    expect(use(`{ "$type": "number", "$value": "{a}" }`, number(1))).toEqual({
      text: `{ "$type": "number", "$value": 1 }`,
      change: "{a} → 1",
      skipped: [],
    })
  })

  it("keeps a $ref a $ref", () => {
    expect(
      use(`{ "$type": "number", "$ref": "#/a" }`, { $value: "{g.b}" }).text,
    ).toBe(`{ "$type": "number", "$ref": "#/g/b" }`)
    expect(
      use(`{ "$type": "number", "$value": { "$ref": "#/a" } }`, {
        $value: "{g.b}",
      }).text,
    ).toBe(`{ "$type": "number", "$value": { "$ref": "#/g/b" } }`)
    expect(use(`{ "$type": "number", "$ref": "#/a" }`, number(7)).text).toBe(
      `{ "$type": "number", "$value": 7 }`,
    )
    expect(
      use(`{ "$type": "number", "$value": { "$ref": "#/a" } }`, number(7)).text,
    ).toBe(`{ "$type": "number", "$value": 7 }`)
  })

  it("reads a link into another collection by the name beside it", () => {
    const linked = (targetVariableName: string) => ({
      $value: 2,
      $extensions: { "com.figma.aliasData": { targetVariableName } },
    })
    const token = `{ "$type": "number", "$value": "{g.b}" }`
    expect(use(token, linked("g/b"))).toMatchObject({
      text: undefined,
      skipped: [],
    })
    expect(use(token, linked("a")).change).toBe("{g.b} → {a}")
    expect(use(token, linked("their/own")).change).toBe("{g.b} → 2")
  })

  it("does not write an alias to a variable no file has", () => {
    expect(
      use(`{ "$type": "number", "$value": "{a}" }`, { $value: "{new.one}" })
        .skipped,
    ).toEqual([
      { token: "use", reason: "points at new.one, which no token file has" },
    ])
  })

  it("follows an alias to a group's own token", () => {
    const { after } = trip(
      {
        "t.json": `{ "g": { "$root": { "$type": "number", "$value": 1 } }, "h": { "$type": "number", "$value": 3 } }`,
      },
      v => (v.h.$value = "{g.$root}"),
    )
    expect(after["t.json"]).toContain(`"$value": "{g.$root}"`)
  })
})

describe("the theme that changed", () => {
  const modes = `{
  // white on black
  "a": {
    "$type": "number",
    "$value": 1, // as light
    "$description": "Kept",
    "$extensions": { "mode": { "light": 1, "dark": { "$value": 0 } } }
  },
  "b": { "$type": "number", "$value": 5 }
}
`
  const set =
    (key: string, by: Record<string, number>) => (v: Json, t: string) => {
      if (t in by) v[key].$value = by[t]
    }

  it("writes $value and the mode it stands for together", () => {
    const { after, changes } = trip({ "t.json": modes }, set("a", { light: 9 }))
    expect(after["t.json"]).toBe(
      modes
        .replace('"$value": 1, //', '"$value": 9, //')
        .replace('"light": 1', '"light": 9'),
    )
    expect(changes).toEqual([{ token: "a", change: "1 → 9 in light" }])
  })

  it("writes another mode alone, in the form its entry has", () => {
    expect(
      trip({ "t.json": modes }, set("a", { dark: 9 })).after["t.json"],
    ).toBe(modes.replace('{ "$value": 0 }', '{ "$value": 9 }'))
  })

  it("gives a token an entry only for a mode that differs", () => {
    const b = (by: Record<string, number>) =>
      trip({ "t.json": modes }, set("b", by)).after["t.json"]
    const line = '"b": { "$type": "number", "$value": 5 }'
    expect(b({ light: 6, dark: 6 })).toBe(
      modes.replace(line, line.replace("5", "6")),
    )
    expect(b({ dark: 6 })).toBe(
      modes.replace(
        line,
        '"b": { "$type": "number", "$value": 5, "$extensions": { "mode": { "dark": 6 } } }',
      ),
    )
    expect(b({ light: 6 })).toBe(
      modes.replace(
        line,
        '"b": { "$type": "number", "$value": 6, "$extensions": { "mode": { "dark": 5 } } }',
      ),
    )
  })

  describe("that are the themes files make", () => {
    const shared = `{
  "both": { "$type": "number", "$value": 1, "$extensions": { "mode": { "light": 2, "dark": 3 } } },
  "one": { "$type": "number", "$value": 4, "$extensions": { "mode": { "dark": 5 } } },
  "none": { "$type": "number", "$value": 6 }
}`
    const themed = {
      "dark.json": { bg: number(0) },
      "light.json": { bg: number(1) },
      "shared.json": shared,
    }
    const to = (token: string, by: Record<string, number>) =>
      trip(themed, set(token, by))

    it("get the value of the theme named like each", () => {
      expect(to("both", { dark: 9 }).after).toEqual({
        "shared.json": shared.replace('"dark": 3', '"dark": 9'),
      })
      expect(to("both", { light: 8, dark: 9 }).after).toEqual({
        "shared.json": shared.replace(
          '"light": 2, "dark": 3',
          '"light": 8, "dark": 9',
        ),
      })
      expect(to("one", { light: 7 }).after).toEqual({
        "shared.json": shared.replace('"$value": 4', '"$value": 7'),
      })
    })

    it("leave a file of a theme's own to its $value", () => {
      expect(to("bg", { dark: 9 }).after["dark.json"]).toBe(
        JSON.stringify({ bg: number(9) }),
      )
    })

    it("cannot part on a value they share", () => {
      const { edits, skipped } = to("none", { dark: 9 })
      expect(edits.size).toBe(0)
      expect(skipped).toEqual([
        {
          token: "none",
          reason:
            "changed in dark only, and shared.json holds it for light too",
        },
      ])
      expect(to("none", { dark: 9, light: 9 }).after["shared.json"]).toBe(
        shared.replace('"$value": 6', '"$value": 9'),
      )
    })
  })

  it("adds two modes at once", () => {
    const three = modes.replace('"light": 1', '"light": 1, "dim": 3')
    expect(
      trip({ "t.json": three }, set("b", { dark: 6, dim: 7 })).after["t.json"],
    ).toContain('"$extensions": { "mode": { "dim": 7, "dark": 6 } }')
  })

  it("writes $value alone when it is a theme of its own", () => {
    const file = `{ "a": { "$type": "number", "$value": 1, "$extensions": { "mode": { "dark": 0 } } } }`
    expect(
      trip({ "t.json": file }, set("a", { default: 2 })).after["t.json"],
    ).toBe(file.replace('"$value": 1', '"$value": 2'))
  })

  const files = {
    "dark.json": { bg: number("{black}") },
    "light.json": { bg: number("{white}") },
    "base.json": { black: number(0), white: number(1) },
  }

  it("writes the theme's own file", () => {
    const { after, changes } = trip(files, (v, theme) => {
      if (theme === "dark") v.bg.$value = "{white}"
    })
    expect(after).toEqual({
      "dark.json": JSON.stringify({ bg: number("{white}") }),
    })
    expect(changes).toEqual([
      { token: "bg", change: "{black} → {white} in dark" },
    ])
  })

  it("writes a shared file once when every theme agrees, and never for one", () => {
    expect(trip(files, v => (v.black.$value = 0.1)).after).toEqual({
      "base.json": JSON.stringify({ black: number(0.1), white: number(1) }),
    })
    const torn = [
      {
        token: "black",
        reason: "changed in dark only, and base.json holds it for light too",
      },
    ]
    const dark = (v: Json, theme: string) => {
      if (theme === "dark") v.black.$value = 0.1
    }
    const one = trip(files, dark)
    expect([one.after, one.changes, one.skipped]).toEqual([{}, [], torn])
    expect(trip(files, dark, { only: ["dark"] }).skipped).toEqual(torn)
    expect(
      trip(files, (v, theme) => (v.black.$value = theme === "dark" ? 2 : 3))
        .skipped,
    ).toEqual([
      {
        token: "black",
        reason:
          "changed to a different value in each of dark, light, and base.json holds one for all of them",
      },
    ])
  })

  it("writes through a resolver: a file, a part of one and its own tokens", () => {
    const resolver = `{
  "version": "2025.10",
  "resolutionOrder": [
    { "type": "set", "name": "base", "sources": [
      { "$ref": "../all.json#/web" },
      { "own": { "$type": "number", "$value": 3 } }
    ] },
    { "type": "modifier", "name": "theme", "contexts": {
      "light": [{ "$ref": "light.json" }],
      "dark": [{ "$ref": "./dark.json" }]
    } }
  ]
}`
    const { after, skipped } = trip(
      {
        "themes/app.resolver.json": resolver,
        "all.json": `{ "ios": { "a": { "$value": 1 } }, "web": { "a": { "$type": "number", "$value": 1 } } }`,
        "themes/light.json": { bg: number(1) },
        "themes/dark.json": { bg: number(0) },
      },
      (v, theme) => {
        v.a.$value = 7
        v.own.$value = 8
        if (theme === "dark") v.bg.$value = 9
      },
    )
    expect(skipped).toEqual([])
    expect(after).toEqual({
      "themes/app.resolver.json": resolver.replace(
        '"$value": 3',
        '"$value": 8',
      ),
      "all.json": `{ "ios": { "a": { "$value": 1 } }, "web": { "a": { "$type": "number", "$value": 7 } } }`,
      "themes/dark.json": JSON.stringify({ bg: number(9) }),
    })
  })
})

describe("the edit", () => {
  it("leaves every other byte of a file with comments and CRLF", () => {
    const file = [
      "{",
      '\t"red": {',
      '\t\t"$type": "color",',
      '\t\t"$value": {',
      '\t\t\t"colorSpace": "srgb", // the web\'s',
      '\t\t\t"components": [',
      "\t\t\t\t1,",
      "\t\t\t\t0, /* green */",
      "\t\t\t\t0",
      "\t\t\t],",
      '\t\t\t"hex": "#ff0000"',
      "\t\t}",
      "\t},",
      '\t"n": { "$type": "number", "$value": 1 },"m": { "$type": "number", "$value": 1 },',
      "}",
    ].join("\r\n")
    const { after, edits } = trip({ "t.json": file }, v => {
      Object.assign(v.red, srgb(1, 1, 0))
      v.n.$value = 11
      v.m.$value = 111
    })
    expect(after["t.json"]).toBe(
      file
        .replace("0, /* green */", "1, /* green */")
        .replace("#ff0000", "#ffff00")
        .replace(
          '"n": { "$type": "number", "$value": 1 }',
          '"n": { "$type": "number", "$value": 11 }',
        )
        .replace(
          '"m": { "$type": "number", "$value": 1 }',
          '"m": { "$type": "number", "$value": 111 }',
        ),
    )
    expect([...edits.values()][0]).toHaveLength(3)
  })
})

describe("what cannot be written", () => {
  it("names a new variable, a deleted one and one that changed type", () => {
    const { edits, changes, skipped } = trip(
      {
        "t.json": {
          gone: number(1),
          typed: number(1),
          empty: number(1),
          curve: { $type: "cubicBezier", $value: [0, 0, 1, 1] },
        },
      },
      v => {
        delete v.gone
        v.typed = { $type: "string", $value: "x" }
        v.empty = { $type: "number", $value: null }
        v.curve = number(1)
        v.fresh = { one: number(1) }
      },
    )
    expect(edits.size + changes.length).toBe(0)
    expect(skipped).toEqual([
      { token: "curve", reason: "not one of the tokens written for Figma" },
      { token: "fresh.one", reason: "no token file has it" },
      { token: "gone", reason: "not in the export" },
      { token: "typed", reason: "it is a string in Figma now" },
      { token: "empty", reason: "it is no value in Figma now" },
    ])
  })

  it("names a color, a size or a time that is no such value", () => {
    const types = {
      c: { $type: "color", $value: "#ff0000" },
      d: { $type: "dimension", $value: { value: 1, unit: "px" } },
    }
    expect(
      trip({ "t.json": types }, v => {
        v.c.$value = { colorSpace: "srgb", components: [1] }
        v.d.$value = { value: "1", unit: "px" }
      }).skipped.map(s => s.reason),
    ).toEqual(["it is no value in Figma now", "it is no value in Figma now"])
  })

  it("names a token of a package, and one a group only extends", () => {
    const { skipped, edits } = trip(
      {
        "t.json": {
          use: number("{acme}"),
          base: { a: number(1) },
          more: { $extends: "{base}", b: number(2) },
        },
        [PACKAGE]: { acme: number(7) },
      },
      v => {
        v.acme.$value = 8
        v.more.a.$value = 9
      },
    )
    expect(edits.size).toBe(0)
    expect(skipped).toEqual([
      {
        token: "more.a",
        reason: "t.json has it only from the group it extends",
      },
      { token: "acme", reason: `${PACKAGE} is not edited from here` },
    ])
  })
})

describe("the export's modes", () => {
  const file = (uri: string, tokens: object, name?: string): ThemeFile => ({
    uri,
    text: JSON.stringify({
      ...tokens,
      ...(name ? { $extensions: { "com.figma.modeName": name } } : {}),
    }),
  })
  const own = [
    file("dark.json", { a: number(0), b: number(0) }),
    file("light.json", { a: number(1), b: number(1) }),
  ]
  const back = (exports: ThemeFile[], from = own) =>
    fromFigma(
      exports,
      chooseSets(
        { tokens: from, resolvers: [], packages: [] },
        [],
        () => undefined,
      ).sets,
      uri => from.find(f => f.uri === uri),
      16,
    )
  const withId = ($value: number) => ({
    ...number($value),
    $extensions: { "com.figma.variableId": "VariableID:1:1" },
  })

  it("are named at the root, or else by the file, less a browser's number", () => {
    const { changes } = back([
      file("out/x.tokens.json", { a: number(5), b: number(1) }, "Light"),
      file("out/dark.tokens (2).json", { a: withId(6), b: withId(0) }),
    ])
    expect(changes).toEqual([
      { token: "a", change: "1 → 5 in light" },
      { token: "a", change: "0 → 6 in dark" },
    ])
  })

  it("can come from two collections with the same modes", () => {
    const { changes, skipped } = back([
      file("One/light.json", { a: number(5) }, "light"),
      file("Two/light.json", { b: number(6) }, "light"),
    ])
    expect(changes.map(c => c.token)).toEqual(["a", "b"])
    expect(skipped).toEqual([])
  })

  it("match one theme whatever its name, and are named when they match none", () => {
    const one = [file("t.json", { a: number(1) })]
    expect(
      back([file("Mode 1.json", { a: number(2) }, "Mode 1")], one).changes,
    ).toEqual([{ token: "a", change: "1 → 2" }])
    expect(
      back([
        file("a.json", { a: number(1), b: number(1) }, "light"),
        file("b.json", { a: number(1) }, "sepia"),
      ]).notes,
    ).toEqual(["Not a theme here, so not read: sepia."])
    expect(() => back([file("b.json", { a: number(1) }, "sepia")])).toThrow(
      new ThemeSetError(
        "No mode in the export (sepia) is a theme here (dark, light).",
      ),
    )
  })

  it("refuses a file Figma did not export, or that is not JSON", () => {
    expect(() => back([file("x.json", { a: number(1) })])).toThrow(
      new ThemeSetError("x.json is not a file Figma exported."),
    )
    expect(() => back([{ uri: "x.json", text: "{" }])).toThrow(
      new ThemeSetError("x.json is not valid JSON."),
    )
  })
})
