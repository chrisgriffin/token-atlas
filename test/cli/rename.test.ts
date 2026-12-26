/**
 * `token-atlas rename` over a real folder: what it writes, what it refuses and
 * leaves untouched, and what it prints. The first case runs F2's own provider
 * on the same files and holds the two to the same bytes.
 */
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("vscode", () => import("../host/vscode-stub"))
// Root may read and write anything, so a file or folder is refused by its mode, whoever runs the tests.
vi.mock("node:fs", async importOriginal => {
  const fs = await importOriginal<typeof import("node:fs")>()
  const readdirSync = ((path: string, options: never) => {
    if (!(fs.statSync(path).mode & 0o444))
      throw Object.assign(new Error(`EACCES: ${path}`), { code: "EACCES" })
    return fs.readdirSync(path, options)
  }) as typeof fs.readdirSync
  const accessSync: typeof fs.accessSync = (path, mode) => {
    fs.accessSync(path, mode)
    if (mode && mode & fs.constants.W_OK && !(fs.statSync(path).mode & 0o222))
      throw Object.assign(new Error(`EACCES: ${String(path)}`), {
        code: "EACCES",
      })
  }
  return {
    ...fs,
    default: { ...fs, accessSync, readdirSync },
    accessSync,
    readdirSync,
  }
})

import { run } from "../../src/cli/rename"
import { registerRename } from "../../src/host/rename"
import {
  invalidateWorkspaceIndex,
  registerIndexInvalidation,
} from "../../src/host/workspaceIndex"
import { registerCodeUsageInvalidation } from "../../src/host/codeUsages"
import * as stub from "../host/vscode-stub"

const json = (v: unknown) => JSON.stringify(v, null, 2) + "\n"

const PRIMITIVES = json({
  color: {
    $type: "color",
    brand: { $value: "#0055ff" },
    "brand-strong": { $value: "#0033aa" },
  },
})
const SEMANTIC = `{
  // one line per token
  "action": {
    "$type": "color",
    "bg": { "$value": "{color.brand}", "$extensions": { "mode": { "dark": "{color.brand}" } } },
    "fg": { "$ref": "#/color/brand" }
  }
}
`
const RESOLVER = json({
  version: "2025.10",
  resolutionOrder: [
    {
      type: "set",
      name: "extra",
      sources: [{ link: { $type: "color", $value: "{color.brand}" } }],
    },
  ],
})
const CSS = `:root { --color-brand: #0055ff; --color-brand-strong: #0033aa; }
.a { color: var(--color-brand); border-color: var(--color-brand-strong); }
`
const TS = "export const a = tokens.color.brand\nexport const b = colorBrand\n"

const FILES = {
  "tokens/primitives.json": PRIMITIVES,
  "tokens/semantic.json": SEMANTIC,
  "tokens/app.resolver.json": RESOLVER,
  "src/app.css": CSS,
  "src/app.ts": TS,
}

let root: string
let printed: string
let complained: string

function put(files: Record<string, string | Buffer>) {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
}
/** Every file under the folder, by path. */
const contents = () =>
  Object.fromEntries(
    readdirSync(root, { recursive: true, withFileTypes: true })
      .filter(e => e.isFile())
      .map(e => join(e.parentPath, e.name))
      .map(p => [p.slice(root.length + 1), readFileSync(p, "utf8")]),
  )
const cli = (...argv: string[]) => {
  printed = complained = ""
  return run(
    argv,
    root,
    text => (printed += text),
    text => (complained += text),
  )
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "token-atlas-"))
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

describe("a rename", () => {
  it("writes the key, every reference and every use in code, as F2 does", async () => {
    put(FILES)
    expect(cli("rename", "color.brand", "accent")).toBe(0)
    const after = contents()
    expect(after).toEqual({
      "tokens/primitives.json": PRIMITIVES.replace('"brand"', '"accent"'),
      "tokens/semantic.json": SEMANTIC.replaceAll(
        "{color.brand}",
        "{color.accent}",
      ).replace("#/color/brand", "#/color/accent"),
      "tokens/app.resolver.json": RESOLVER.replace(
        "{color.brand}",
        "{color.accent}",
      ),
      "src/app.css": CSS.replace("--color-brand:", "--color-accent:").replace(
        "var(--color-brand)",
        "var(--color-accent)",
      ),
      "src/app.ts": TS.replace("color.brand", "color.accent").replace(
        "colorBrand",
        "colorAccent",
      ),
    })
    expect(printed).toBe(
      `Renamed color.brand to color.accent: 9 changes in 5 files.
  tokens/primitives.json    1
  tokens/semantic.json      3
  tokens/app.resolver.json  1
  src/app.css               2
  src/app.ts                2
`,
    )
    expect(
      await renamedByF2("tokens/primitives.json", "brand", "accent"),
    ).toEqual(after)
  })

  it("renames a group, and takes the new name as a full path", () => {
    put(FILES)
    expect(cli("rename", "color", "palette")).toBe(0)
    expect(contents()["src/app.css"]).toBe(
      CSS.replaceAll("--color-", "--palette-"),
    )
    expect(cli("rename", "palette.brand", "palette.accent")).toBe(0)
    expect(contents()["tokens/semantic.json"]).toContain(
      '"$value": "{palette.accent}"',
    )
  })

  it("keeps the old name as an alias when asked", () => {
    put({
      ...FILES,
      "tokens/old.json": json({
        old: {
          $type: "color",
          $value: "#000000",
          $deprecated: "use {color.brand} instead",
        },
      }),
    })
    expect(cli("rename", "color.brand", "accent", "--keep-alias")).toBe(0)
    const { color } = JSON.parse(contents()["tokens/primitives.json"])
    expect(color.brand.$value).toBe("{color.accent}")
    expect(color.brand.$deprecated).toContain("{color.accent}")
    expect(contents()["tokens/old.json"]).toContain(
      "use {color.accent} instead",
    )
  })
})

describe("an alias kept for a token that is itself deprecated", () => {
  it("points at the new name when its replacement is gone", () => {
    const old = {
      $type: "number",
      $value: 1,
      $deprecated: "use {gone} instead",
    }
    put({ "a.json": json({ old }) })
    expect(cli("rename", "old", "older", "--keep-alias")).toBe(0)
    const after = JSON.parse(contents()["a.json"])
    expect(after.older).toEqual(old)
    expect(after.old.$value).toBe("{older}")
  })
})

const LIGHT = json({ bg: { $type: "color", $value: "#ffffff" } })
const DARK = json({ bg: { $type: "color", $value: "#000000" } })

describe("a path two files define", () => {
  const CARD = json({ card: { $type: "color", $value: "{bg}" } })
  beforeEach(() =>
    put({ "light.json": LIGHT, "dark.json": DARK, "card.json": CARD }),
  )

  it("is refused, naming the files", () => {
    expect(cli("rename", "bg", "surface")).toBe(1)
    expect(complained).toBe(
      '"bg" is defined in 2 files. Pass --file with one of them, or --all to rename it in each:\n  dark.json\n  light.json\n',
    )
    expect(contents()["light.json"]).toBe(LIGHT)
    expect(cli("rename", "bg", "surface", "--json")).toBe(1)
    expect(JSON.parse(printed).definedIn).toEqual(["dark.json", "light.json"])
  })

  it("is renamed in one with --file", () => {
    expect(cli("rename", "bg", "surface", "--file", "./light.json")).toBe(0)
    expect(contents()).toEqual({
      "light.json": LIGHT.replace("bg", "surface"),
      "dark.json": DARK,
      "card.json": CARD.replace("{bg}", "{surface}"),
    })
  })

  it("is renamed in each with --all, every other file once", () => {
    expect(cli("rename", "bg", "surface", "--all")).toBe(0)
    expect(contents()).toEqual({
      "light.json": LIGHT.replace("bg", "surface"),
      "dark.json": DARK.replace("bg", "surface"),
      "card.json": CARD.replace("{bg}", "{surface}"),
    })
  })

  it("is refused when --file names a file that does not define it", () => {
    expect(cli("rename", "bg", "surface", "--file", "card.json")).toBe(1)
    expect(complained).toBe(
      'card.json does not define "bg". These do:\n  dark.json\n  light.json\n',
    )
  })

  it("takes --file from where it runs, or as an absolute path", () => {
    put({ "packages/ds/light.json": LIGHT, "packages/ds/dark.json": DARK })
    const at = (file: string) =>
      run(
        ["rename", "bg", "surface", "--cwd", "packages/ds", "--file", file],
        root,
        () => {},
        text => (complained = text),
      )
    expect(at("packages/ds/light.json")).toBe(0)
    expect(contents()["packages/ds/light.json"]).toBe(
      LIGHT.replace("bg", "surface"),
    )
    expect(at(join(root, "packages/ds/dark.json"))).toBe(0)
    expect(contents()["packages/ds/dark.json"]).toBe(
      DARK.replace("bg", "surface"),
    )
  })
})

describe("a file or settings as Windows leaves them (#176)", () => {
  it("--file finds a file by another name the disk opens it by", () => {
    put({ "ds/light.json": LIGHT, "ds/dark.json": DARK })
    // As `DS/light.json` on a disk that ignores letter case, on any disk.
    symlinkSync(join(root, "ds"), join(root, "Design"), "junction")
    expect(cli("rename", "bg", "surface", "--file", "Design/light.json")).toBe(
      0,
    )
    expect(contents()["ds/light.json"]).toBe(LIGHT.replace("bg", "surface"))
    expect(contents()["ds/dark.json"]).toBe(DARK)
  })

  it("--file names no file: says which define the token", () => {
    put({ "light.json": LIGHT, "dark.json": DARK })
    expect(cli("rename", "bg", "surface", "--file", "gone.json")).toBe(1)
    expect(complained).toBe(
      'gone.json does not define "bg". These do:\n  dark.json\n  light.json\n',
    )
  })

  it("--file takes the file by the name given before one the disk leads to", () => {
    put({ "other.json": DARK, "sub/light.json": LIGHT })
    symlinkSync(join(root, "other.json"), join(root, "light.json"))
    expect(
      run(
        ["rename", "bg", "surface", "--cwd", "..", "--file", "light.json"],
        join(root, "sub"),
        () => {},
        text => (complained = text),
      ),
    ).toBe(0)
    expect(contents()["sub/light.json"]).toBe(LIGHT.replace("bg", "surface"))
    expect(contents()["other.json"]).toBe(DARK)
  })

  it("reads settings that start with a byte order mark", () => {
    put({
      "a.json": LIGHT,
      "b.json": DARK,
      ".vscode/settings.json": `\uFEFF${json({ "tokenAtlas.exclude": ["b.json"] })}`,
    })
    expect(cli("rename", "bg", "surface")).toBe(0)
    expect(contents()["a.json"]).toBe(LIGHT.replace("bg", "surface"))
    expect(contents()["b.json"]).toBe(DARK)
  })
})

describe("a resolver's inline tokens", () => {
  it("are renamed where they are defined, in each source with --all", () => {
    const text = json({
      version: "2025.10",
      resolutionOrder: [
        {
          type: "set",
          name: "a",
          sources: [{ bg: { $type: "color", $value: "#ffffff" } }],
        },
        {
          type: "set",
          name: "b",
          sources: [{ bg: { $type: "color", $value: "#000000" } }],
        },
      ],
    })
    put({ "app.resolver.json": text })
    expect(cli("rename", "bg", "surface")).toBe(1)
    expect(complained).toContain("defined more than once in one file")
    expect(cli("rename", "bg", "surface", "--all")).toBe(0)
    expect(contents()["app.resolver.json"]).toBe(
      text.replaceAll('"bg"', '"surface"'),
    )
  })

  it("are renamed alone with --file and --all when another file defines the path", () => {
    const text = json({
      version: "2025.10",
      resolutionOrder: ["a", "b"].map(name => ({
        type: "set",
        name,
        sources: [{ bg: { $type: "color", $value: "#ffffff" } }],
      })),
    })
    const light = json({ bg: { $type: "color", $value: "#ffffff" } })
    put({ "app.resolver.json": text, "light.tokens.json": light })
    expect(cli("rename", "bg", "surface", "--file", "app.resolver.json")).toBe(
      1,
    )
    expect(complained).toBe(
      '"bg" is defined more than once in one file. Pass --all to rename it in each place:\n  app.resolver.json\n',
    )
    expect(
      cli("rename", "bg", "surface", "--file", "app.resolver.json", "--all"),
    ).toBe(0)
    expect(contents()["app.resolver.json"]).toBe(
      text.replaceAll('"bg"', '"surface"'),
    )
    expect(contents()["light.tokens.json"]).toBe(light)
  })
})

describe("a refusal writes nothing", () => {
  it.each([
    [
      ["color.missing", "x"],
      'No token or group is named "color.missing" in the 3 token files found.',
    ],
    [
      ["color.brand", "brand-strong"],
      '"color" already has a token or group named "brand-strong".',
    ],
    [["color.brand", "a{b"], "a{b"],
  ])("rename %j", (argv, message) => {
    put(FILES)
    expect(cli("rename", ...argv)).toBe(1)
    expect(complained).toContain(message)
    expect(printed).toBe("")
    expect(contents()).toEqual(FILES)
  })

  it("a taken name in one of the files --all covers", () => {
    const files = {
      "a.json": json({ bg: { $type: "number", $value: 1 } }),
      "b.json": json({
        bg: { $type: "number", $value: 1 },
        surface: { $type: "number", $value: 2 },
      }),
    }
    put(files)
    expect(cli("rename", "bg", "surface", "--all")).toBe(1)
    expect(contents()).toEqual(files)
  })

  it("a file that cannot be written", () => {
    put(FILES)
    chmodSync(join(root, "src/app.ts"), 0o444)
    expect(cli("rename", "color.brand", "accent")).toBe(1)
    expect(complained).toBe("src/app.ts cannot be written.\n")
    expect(contents()).toEqual(FILES)
  })

  it("an error that is no refusal keeps its stack", () => {
    put(FILES)
    const broken = () => {
      throw new Error("EPIPE")
    }
    expect(() =>
      run(["rename", "color.brand", "accent"], root, broken, broken),
    ).toThrow("EPIPE")
  })

  it("a folder that is not there", () => {
    expect(cli("rename", "a", "b", "--cwd", "nowhere")).toBe(1)
    expect(complained).toContain("nowhere")
  })

  it("and says so as data with --json", () => {
    put({ "a.json": json({ a: { $type: "number", $value: 1 } }) })
    expect(cli("rename", "b", "c", "--json")).toBe(1)
    expect(JSON.parse(printed)).toEqual({
      error: 'No token or group is named "b" in the 1 token file found.',
    })
    expect(complained).toBe("")
  })
})

describe("the folder's settings", () => {
  const settings = (text: string) => put({ ".vscode/settings.json": text })

  it("choose the files and whether the old name stays, comments allowed", () => {
    put({ ...FILES, "legacy/app.css": CSS })
    settings(`{
  // ours
  "tokenAtlas.include": ["tokens/**/*.json"],
  "tokenAtlas.exclude": ["legacy"],
  "tokenAtlas.deprecationWorkflow": true,
}`)
    expect(cli("rename", "color.brand", "accent")).toBe(0)
    expect(contents()["legacy/app.css"]).toBe(CSS)
    expect(
      JSON.parse(contents()["tokens/primitives.json"]).color,
    ).toHaveProperty("brand")
    expect(cli("rename", "color.accent", "ink", "--no-keep-alias")).toBe(0)
    expect(
      JSON.parse(contents()["tokens/primitives.json"]).color,
    ).not.toHaveProperty("accent")
  })

  it("fall back to the defaults when it holds none, or an empty include", () => {
    put({ ...FILES, "node_modules/x/app.css": CSS })
    settings('{ "tokenAtlas.include": [] }')
    expect(cli("rename", "color.brand", "accent")).toBe(0)
    expect(contents()["node_modules/x/app.css"]).toBe(CSS)
    settings("null")
    expect(cli("rename", "color.accent", "ink")).toBe(0)
    settings("// nothing\n")
    expect(cli("rename", "color.ink", "hue")).toBe(0)
    settings("")
    expect(cli("rename", "color.hue", "tint")).toBe(0)
  })

  it("never reach an install, even with an exclude that leaves it out", () => {
    const installed = {
      "node_modules/@acme/tokens/t.json": PRIMITIVES,
      "node_modules/@acme/tokens/app.resolver.json": RESOLVER,
      "node_modules/@acme/tokens/index.js": TS,
      "app/node_modules/x/app.css": CSS,
    }
    put({ ...FILES, ...installed })
    settings('{ "tokenAtlas.exclude": ["**/generated/**"] }')
    expect(cli("rename", "color.brand", "accent")).toBe(0)
    for (const [uri, text] of Object.entries(installed))
      expect(contents()[uri]).toBe(text)
    expect(contents()["src/app.css"]).not.toBe(CSS)
  })

  it("stop the rename when they cannot be read", () => {
    put(FILES)
    settings("{ nope")
    expect(cli("rename", "color.brand", "accent")).toBe(1)
    expect(complained).toBe(".vscode/settings.json is not valid JSON.\n")
  })
})

describe("installed packages the settings name", () => {
  const PACKAGE = json({
    acme: { color: { brand: { $type: "color", $value: "#0055ff" } } },
  })
  const HOME = "node_modules/@acme/tokens"
  const list = (...packages: string[]) =>
    put({
      ".vscode/settings.json": JSON.stringify({
        "tokenAtlas.packages": packages,
      }),
    })

  it("keep their names: a use that is a package's own stays", () => {
    const css = "a { color: var(--acme-color-brand); top: var(--color-brand) }"
    put({
      ...FILES,
      "own.css": css,
      [`${HOME}/dist/tokens.json`]: PACKAGE,
      [`${HOME}/package.json`]: json({ $type: "commonjs" }),
      [`${HOME}/meta.json`]: "{}",
      [`${HOME}/node_modules/dep/tokens.json`]: json({ color: {} }),
    })
    list("@acme/tokens")
    expect(cli("rename", "color.brand", "accent")).toBe(0)
    expect(contents()["own.css"]).toBe(
      css.replace("var(--color-brand)", "var(--color-accent)"),
    )
    expect(contents()[`${HOME}/dist/tokens.json`]).toBe(PACKAGE)
  })

  it("refuse a rename of their own token, from one file in one beside a nested package.json", () => {
    put({ ...FILES, "app/package.json": "{}", [`app/${HOME}/t.json`]: PACKAGE })
    list("@acme/tokens/t.json")
    expect(cli("rename", "acme.color.brand", "main")).toBe(1)
    expect(complained).toBe(
      `"acme.color.brand" is defined in an installed package, app/${HOME}/t.json, so it cannot be renamed here.\n`,
    )
  })

  it("are looked for only where the folder's own files are", () => {
    put({ ...FILES, [`${HOME}/t.json`]: PACKAGE, "build/x/package.json": "{}" })
    chmodSync(join(root, "build"), 0o000)
    try {
      list("@acme/tokens")
      expect(cli("rename", "color.brand", "accent")).toBe(0)
    } finally {
      chmodSync(join(root, "build"), 0o755)
    }
  })

  it("stop the rename when one is not installed, or is no package", () => {
    put({ ...FILES, [`${HOME}/t.json`]: PACKAGE })
    for (const entry of ["@acme/gone", "@acme/tokens/gone", "../up"]) {
      list(entry)
      expect(cli("rename", "color.brand", "accent")).toBe(1)
      expect(complained).toContain(
        `"${entry}" from tokenAtlas.packages is not in node_modules.`,
      )
    }
  })
})

describe("component and HTML files", () => {
  it("are renamed in their styles, scripts, attributes and expressions", () => {
    const svelte = `<script>const a = tokens.color.brand</script>
<p style="color: var(--color-brand)">{colorBrand} color.brand</p>
<style lang="scss">p { color: $color-brand }</style>
`
    put({
      ...FILES,
      "a.svelte": svelte,
      "b.htm": "<a style='--x: var(--color-brand)'>",
    })
    expect(cli("rename", "color.brand", "accent")).toBe(0)
    expect(contents()["a.svelte"]).toBe(
      svelte
        .replace("tokens.color.brand", "tokens.color.accent")
        .replace("--color-brand", "--color-accent")
        .replace("colorBrand", "colorAccent")
        .replace("$color-brand", "$color-accent"),
    )
    expect(contents()["b.htm"]).toBe("<a style='--x: var(--color-accent)'>")
  })
})

describe("files it cannot edit", () => {
  it("are left alone: a generated one named, the rest skipped as the editor does", () => {
    const generated =
      "/* Do not edit directly, this file was auto-generated. */\n" + CSS
    const latin = Buffer.concat([Buffer.from(CSS), Buffer.from([0xe9, 0x0a])])
    put({
      ...FILES,
      "gen/tokens.css": generated,
      "src/latin.css": latin,
      "src/huge.css": CSS + " ".repeat(2 * 1024 * 1024),
      "src/other.css": "a { color: red }",
      "data.json": '{ "color": "brand" }',
    })
    symlinkSync(join(root, "src/app.css"), join(root, "src/link.css"))
    expect(cli("rename", "color.brand", "accent")).toBe(0)
    expect(printed).toContain(
      "Left alone, since each says it was generated. Run your export tool to update:\n  gen/tokens.css\n",
    )
    expect(readFileSync(join(root, "src/latin.css"))).toEqual(latin)
    expect(contents()["gen/tokens.css"]).toBe(generated)
    expect(contents()["src/huge.css"]).toContain("--color-brand:")
  })

  it("keep a byte order mark and CRLF line endings", () => {
    const text = "\uFEFF" + PRIMITIVES.replaceAll("\n", "\r\n")
    put({ "a.json": text })
    expect(cli("rename", "color.brand", "accent")).toBe(0)
    expect(contents()["a.json"]).toBe(text.replace('"brand"', '"accent"'))
  })
})

describe("what it prints", () => {
  it("--dry-run shows each changed line and writes nothing", () => {
    put({
      "a.json": PRIMITIVES,
      "a.css": CSS,
      "b.css": "a{color:var(--color-brand)}",
    })
    expect(cli("rename", "color.brand", "accent", "--dry-run")).toBe(0)
    expect(printed)
      .toBe(`Would rename color.brand to color.accent: 4 changes in 3 files.
  a.json  1
  a.css   2
  b.css   1

a.json:4
-     "brand": {
+     "accent": {

a.css:1
- :root { --color-brand: #0055ff; --color-brand-strong: #0033aa; }
+ :root { --color-accent: #0055ff; --color-brand-strong: #0033aa; }

a.css:2
- .a { color: var(--color-brand); border-color: var(--color-brand-strong); }
+ .a { color: var(--color-accent); border-color: var(--color-brand-strong); }

b.css:1
- a{color:var(--color-brand)}
+ a{color:var(--color-accent)}
`)
    expect(contents()["a.css"]).toBe(CSS)
  })

  it("--dry-run shows two edits on one line once", () => {
    put({
      "a.json": json({ x: { $type: "number", $value: 1 } }),
      "a.ts": "f(tokens.x, tokens.x)\n",
    })
    expect(cli("rename", "x", "y", "--dry-run")).toBe(0)
    expect(printed).toContain(
      "a.ts:1\n- f(tokens.x, tokens.x)\n+ f(tokens.y, tokens.y)\n",
    )
  })

  it("--json is the result as data", () => {
    put({
      "a.json": PRIMITIVES,
      "gen.css": "/* @generated */ a{color:var(--color-brand)}",
    })
    expect(cli("rename", "color.brand", "accent", "--json", "--dry-run")).toBe(
      0,
    )
    expect(JSON.parse(printed)).toEqual({
      from: "color.brand",
      to: "color.accent",
      dryRun: true,
      changes: 1,
      files: [{ file: "a.json", changes: 1 }],
      generated: ["gen.css"],
    })
  })

  it("the same name is nothing to do", () => {
    put(FILES)
    expect(cli("rename", "color.brand", "brand")).toBe(0)
    expect(printed).toBe(
      "color.brand already has that name. Nothing changed.\n",
    )
    expect(contents()).toEqual(FILES)
  })

  it("--help and --version", () => {
    expect(cli("--help")).toBe(0)
    expect(printed).toContain("Usage: token-atlas rename")
    vi.stubEnv("TOKEN_ATLAS_VERSION", "9.9.9")
    expect(cli("--version")).toBe(0)
    expect(printed).toBe("9.9.9\n")
    vi.unstubAllEnvs()
  })

  it.each([
    [[], "Name a command."],
    [["lint"], 'There is no "lint" command.'],
    [["rename", "a"], "rename takes a token and its new name."],
    [["rename", "a", "b", "c"], "rename takes a token and its new name."],
    [["rename", "a.b", "c.d"], '"c.d" is in another group.'],
    [["rename", "a", "b", "--nope"], "--nope"],
  ])("a wrong command line %j exits 2 with the usage", (argv, message) => {
    expect(cli(...argv)).toBe(2)
    expect(complained).toContain(message)
    expect(complained).toContain("Usage: token-atlas rename")
  })
})

describe("the entry", () => {
  it("runs the process's own command line", async () => {
    put(FILES)
    const argv = process.argv
    const out = vi.spyOn(process.stdout, "write").mockReturnValue(true)
    const err = vi.spyOn(process.stderr, "write").mockReturnValue(true)
    try {
      process.argv = [
        "node",
        "token-atlas",
        "rename",
        "color.brand",
        "accent",
        "--cwd",
        root,
      ]
      await import("../../src/cli/main")
      expect(process.exitCode).toBe(0)
      expect(out.mock.calls.join("")).toContain("Renamed color.brand")
      process.argv = ["node", "token-atlas"]
      vi.resetModules()
      await import("../../src/cli/main")
      expect(process.exitCode).toBe(2)
      expect(err.mock.calls.join("")).toContain("Name a command.")
    } finally {
      process.argv = argv
      process.exitCode = undefined
      out.mockRestore()
      err.mockRestore()
    }
  })
})

/** What F2 on `name`'s key in `path` leaves in every file, starting from `FILES`. */
async function renamedByF2(path: string, name: string, newName: string) {
  stub.reset()
  for (const [p, text] of Object.entries(FILES)) stub.disk.set(`/ws/${p}`, text)
  const context = { subscriptions: [] } as never
  registerIndexInvalidation(context)
  registerCodeUsageInvalidation(context)
  registerRename(context)
  stub.emit("onDidChangeWorkspaceFolders")
  invalidateWorkspaceIndex()
  const docs = Object.fromEntries(
    Object.entries(FILES).map(([p, text]) => [
      p,
      stub.codeDocument(text, p.slice(p.lastIndexOf(".") + 1), `/ws/${p}`),
    ]),
  )
  vi.spyOn(stub.workspace, "openTextDocument").mockImplementation(
    async (uri: stub.Uri) => docs[uri.path.slice("/ws/".length)] as never,
  )
  const doc = docs[path]
  const at = doc.positionAt(doc.getText().indexOf(`"${name}"`) + 1)
  const provider = stub.renameProviders.at(-1) as {
    provideRenameEdits(
      doc: unknown,
      at: unknown,
      name: string,
    ): Promise<stub.WorkspaceEdit>
  }
  const { replacements } = await provider.provideRenameEdits(doc, at, newName)
  vi.restoreAllMocks()
  return Object.fromEntries(
    Object.entries(FILES).map(([p, text]) => [
      p,
      replacements
        .filter(r => r.uri.path === `/ws/${p}`)
        .map(r => ({
          start: docs[p].offsetAt(r.range.start as stub.Position),
          end: docs[p].offsetAt(r.range.end as stub.Position),
          content: r.content,
        }))
        .sort((a, b) => b.start - a.start)
        .reduce(
          (t, e) => t.slice(0, e.start) + e.content + t.slice(e.end),
          text,
        ),
    ]),
  )
}
