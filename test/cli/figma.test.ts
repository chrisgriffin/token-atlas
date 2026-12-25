/** `token-atlas to-figma` over a real folder: what it writes, prints and refuses. */
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { run } from "../../src/cli/run"

const json = (v: unknown) => JSON.stringify(v, null, 2) + "\n"
const number = ($value: unknown) => ({ $type: "number", $value })

let root: string
let printed: string
let complained: string

const put = (files: Record<string, string | object>) => {
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(
      join(root, path),
      typeof content === "string" ? content : json(content),
    )
  }
}
const cli = (...argv: string[]) => {
  printed = complained = ""
  return run(
    ["to-figma", ...argv],
    root,
    text => (printed += text),
    text => (complained += text),
  )
}
const written = (path: string) =>
  JSON.parse(readFileSync(join(root, path), "utf8"))

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "to-figma-"))
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

describe("token-atlas to-figma", () => {
  it("writes a file per theme from the folder's resolver, and says what it left", () => {
    cpSync("examples/09-resolver", root, { recursive: true })
    put({ "extra.tokens.json": { a: number(1) } })
    expect(cli()).toBe(0)
    expect(readdirSync(join(root, "dist/figma")).sort()).toEqual([
      "dark.tokens.json",
      "darkHighContrast.tokens.json",
      "light.tokens.json",
    ])
    expect(written("dist/figma/dark.tokens.json").theme.accent.$value).toBe(
      "{color.blue-400}",
    )
    expect(printed).toContain("Wrote 3 files for Figma")
    expect(printed).toContain(
      "Not in the resolver, so not written: extra.tokens.json.",
    )
  })

  it("writes the same again over its own files, and never reads them", () => {
    cpSync("examples/04-theming", root, { recursive: true })
    put({ ".vscode/settings.json": { "tokenAtlas.exclude": [] } })
    expect(cli()).toBe(0)
    const first = printed
    expect(cli()).toBe(0)
    expect(printed).toBe(first)
  })

  it("follows the folder's settings, and --out before them", () => {
    put({
      "tokens.json": {
        gap: { $type: "dimension", $value: { value: 2, unit: "rem" } },
      },
      ".vscode/settings.json": {
        "tokenAtlas.rootFontSize": 10,
        "tokenAtlas.figmaFolder": "figma",
      },
    })
    expect(cli()).toBe(0)
    expect(written("figma/default.tokens.json").gap.$value.value).toBe(20)
    expect(cli("--out", join(root, "else/where"))).toBe(0)
    expect(written("else/where/default.tokens.json").gap).toBeDefined()
    put({ ".vscode/settings.json": { "tokenAtlas.rootFontSize": 0 } })
    expect(cli()).toBe(0)
    expect(written("dist/figma/default.tokens.json").gap.$value.value).toBe(32)
  })

  it("replaces no file but Figma's own or its own", () => {
    put({
      "light.tokens.json": { a: number(1) },
      "dark.tokens.json": { a: number(0) },
    })
    expect(cli("--out", ".")).toBe(1)
    expect(complained).toBe(
      "./dark.tokens.json is not a file Figma exported or this command wrote, so nothing was written.\n",
    )
    expect(written("light.tokens.json")).toEqual({ a: number(1) })
  })

  it("names what an earlier run left in the folder", () => {
    put({ "a.json": { x: number(1) }, "b.json": { x: number(2) } })
    expect(cli()).toBe(0)
    rmSync(join(root, "b.json"))
    put({ "dist/figma/mine.tokens.json": {}, "dist/figma/notes.txt": "x" })
    expect(cli()).toBe(0)
    expect(printed).toContain(
      "Still in dist/figma from an earlier run, so leave out of Figma: a.tokens.json, b.tokens.json.",
    )
    rmSync(join(root, "dist/figma/a.tokens.json"))
    cli()
    expect(printed).toContain("leave out of Figma: b.tokens.json.")
  })

  it("writes from the files named, with what their aliases reach", () => {
    put({
      "app.json": { a: number("{base.b}") },
      "base.json": { base: { b: number("{acme}"), other: number(3) } },
      "node_modules/@acme/tokens/t.json": { acme: number(7) },
      ".vscode/settings.json": { "tokenAtlas.packages": ["@acme/tokens"] },
    })
    expect(cli("./app.json")).toBe(0)
    expect(written("dist/figma/default.tokens.json")).toMatchObject({
      a: number("{base.b}"),
      base: { b: number("{acme}") },
      acme: number(7),
    })
    expect(printed).toContain("with 3 variables:")
  })

  it("reads a file Figma exported only when it is named", () => {
    put({
      "Mode 1.tokens.json": {
        a: number(1),
        $extensions: { "com.figma.modeName": "Mode 1" },
      },
    })
    expect(cli()).toBe(1)
    expect(complained).toBe(
      "Every token file here is one Figma exported. Name the ones to use.\n",
    )
    expect(cli("Mode 1.tokens.json")).toBe(0)
  })

  it("asks which resolver when there are several, and takes the one named", () => {
    const resolver = (n: number) => ({
      version: "2025.10",
      resolutionOrder: [
        { type: "set", name: "s", sources: [{ a: number(n) }] },
      ],
    })
    put({
      "a.resolver.json": resolver(1),
      "b.resolver.json": resolver(2),
      "t.json": { b: number(1) },
    })
    expect(cli()).toBe(1)
    expect(complained).toBe(
      "Name one resolver: a.resolver.json, b.resolver.json.\n",
    )
    expect(cli("b.resolver.json")).toBe(0)
    expect(written("dist/figma/default.tokens.json").a.$value).toBe(2)
    expect(cli("b.resolver.json", "t.json")).toBe(1)
    expect(complained).toBe(
      "b.resolver.json is a resolver, which names its own files. Name it alone.\n",
    )
  })

  it("finds a resolver's files from the resolver's folder", () => {
    put({
      "themes/app.resolver.json": {
        version: "2025.10",
        resolutionOrder: [
          {
            type: "set",
            name: "s",
            sources: [{ $ref: "../base.json" }, { $ref: "./own.json" }],
          },
        ],
      },
      "base.json": { a: number(1) },
      "themes/own.json": { b: number("{a}") },
    })
    expect(cli()).toBe(0)
    expect(printed).toContain("with 2 variables:")
    expect(printed).not.toContain("Not in the resolver")
  })

  it("prints the result as JSON, and writes nothing in a dry run", () => {
    put({ "t.json": { a: number(1), s: { $type: "shadow", $value: {} } } })
    expect(cli("--json", "--dry-run")).toBe(0)
    expect(JSON.parse(printed)).toEqual({
      dryRun: true,
      files: [{ theme: "default", file: "dist/figma/default.tokens.json" }],
      variables: 1,
      left: [{ token: "s", reason: "Figma has no variable of type shadow" }],
      changed: [],
      stale: [],
      notes: [],
    })
    expect(readdirSync(root)).toEqual(["t.json"])
    expect(cli("--dry-run")).toBe(0)
    expect(printed).toMatch(/^Would write 1 file/)
  })

  it("refuses a folder with no tokens, an unknown file and a folder it cannot make", () => {
    expect(cli()).toBe(1)
    expect(complained).toBe("There are no token files here.\n")
    put({ "t.json": { a: number(1) }, busy: "a file" })
    expect(cli("nope.json", "--json")).toBe(1)
    expect(JSON.parse(printed).error).toBe(
      "nope.json is not a token file or a resolver.",
    )
    expect(cli("--out", "busy/figma")).toBe(1)
    expect(complained).toMatch(/ENOTDIR|EEXIST/)
  })

  it("refuses an --out it cannot list, and passes a folder in it by", () => {
    put({ "t.json": { a: number(1) }, "out/old.tokens.json/x.txt": "a folder" })
    expect(cli("--out", "t.json", "--json")).toBe(1)
    expect(JSON.parse(printed).error).toMatch(/ENOTDIR/)
    expect(cli("--out", "out")).toBe(0)
    expect(written("out/default.tokens.json").a.$value).toBe(1)
  })

  it("brings what a resolver's themes point at in an installed package", () => {
    const color = (hex: string) => ({ $type: "color", $value: hex })
    const link = (to: string) => ({ $type: "color", $value: `{${to}}` })
    put({
      ".vscode/settings.json": { "tokenAtlas.packages": ["acme"] },
      "node_modules/acme/tokens.json": {
        acme: { white: link("base.0"), ink: color("#101010") },
        base: { 0: color("#ffffff"), 1: color("#eeeeee") },
        kit: { edge: color("#abcdef") },
      },
      "light.json": { bg: link("acme.white"), card: { $extends: "{kit}" } },
      "dark.json": { bg: link("acme.ink"), card: { edge: link("bg") } },
      "theme.resolver.json": {
        version: "2025.10",
        resolutionOrder: [
          {
            type: "modifier",
            name: "theme",
            contexts: {
              light: [{ $ref: "light.json" }],
              dark: [{ $ref: "dark.json" }],
            },
          },
        ],
      },
    })
    expect(cli("--json")).toBe(0)
    const light = written("dist/figma/light.tokens.json")
    expect(light.card.edge.$value.hex).toBe("#abcdef")
    expect(JSON.parse(printed).left).toEqual([])
    expect(light.bg.$value).toBe("{acme.white}")
  })

  it("refuses the other command's options", () => {
    put({ "t.json": { a: number(1) } })
    expect(cli("--all")).toBe(2)
    expect(complained).toMatch(/^to-figma has no --all option\./)
    expect(
      run(
        ["rename", "a", "b", "--out", "x"],
        root,
        () => {},
        t => (complained = t),
      ),
    ).toBe(2)
    expect(complained).toMatch(/^rename has no --out option\./)
  })
})
