/** `token-atlas from-figma` over a real folder: what it shows, and that it writes only when told. */
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { run } from "../../src/cli/run"

const number = ($value: unknown) => ({ $type: "number", $value })

let root: string
let printed: string
let complained: string

const put = (files: Record<string, string | object>) => {
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(
      join(root, path),
      typeof content === "string" ? content : JSON.stringify(content),
    )
  }
}
const cli = (...argv: string[]) => {
  printed = complained = ""
  return run(
    argv,
    root,
    text => (printed += text),
    text => (complained += text),
  )
}
const read = (path: string) => readFileSync(join(root, path), "utf8")
/** Change a file's text, as a designer's export differs from what was sent. */
const swap = (path: string, from: string, to: string) => {
  expect(read(path)).toContain(from)
  writeFileSync(join(root, path), read(path).replace(from, to))
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "from-figma-"))
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

const TOKENS = `\uFEFF{
  "gap": { "$type": "dimension", "$value": { "value": 1, "unit": "rem" } },
  "wide": { "$type": "dimension", "$value": "{gap}" }
}
`

describe("token-atlas from-figma", () => {
  it("shows each change and its line, and writes them only with --write", () => {
    put({ "t.json": TOKENS })
    expect(cli("to-figma")).toBe(0)
    swap("dist/figma/default.tokens.json", '"value": 16', '"value": 20')
    expect(cli("from-figma", "dist/figma")).toBe(0)
    expect(printed).toBe(`Changed in Figma, 1 token:
  gap  16px → 20px

t.json:2
-   "gap": { "$type": "dimension", "$value": { "value": 1, "unit": "rem" } },
+   "gap": { "$type": "dimension", "$value": { "value": 1.25, "unit": "rem" } },

Nothing is written yet. Run it again with --write to write these changes.
`)
    expect(read("t.json")).toBe(TOKENS)

    expect(cli("from-figma", "dist/figma", "--write")).toBe(0)
    expect(printed).toBe("Changed as in Figma, 1 token:\n  gap  16px → 20px\n")
    expect(read("t.json")).toBe(TOKENS.replace('"value": 1,', '"value": 1.25,'))
    expect(cli("from-figma", "dist/figma")).toBe(0)
    expect(printed).toBe("Nothing to bring back from Figma.\n")
  })

  it("reads one file of a resolver's themes and writes the file that holds it", () => {
    cpSync("examples/09-resolver", root, { recursive: true })
    cli("to-figma")
    const light = "dist/figma/light.tokens.json"
    swap(light, "{color.blue-600}", "{color.white}")
    expect(cli("from-figma", light, "--json", "--write")).toBe(0)
    expect(JSON.parse(printed)).toEqual({
      written: true,
      files: ["theme/light.tokens.json"],
      changes: [
        {
          token: "theme.accent",
          change: "{color.blue-600} → {color.white} in light",
        },
      ],
      skipped: [],
      notes: [],
    })
    expect(read("theme/light.tokens.json")).toBe(
      readFileSync(
        "examples/09-resolver/theme/light.tokens.json",
        "utf8",
      ).replace("{color.blue-600}", "{color.white}"),
    )
    const dark = "dist/figma/dark.tokens.json"
    swap(dark, "{color.blue-400}", "{color.white}")
    expect(cli("from-figma", dark)).toBe(0)
    expect(printed).toBe(`No change from Figma that can be written.

Not brought back, 1 token:
  theme.accent  changed in dark only, and theme/dark.tokens.json holds it for darkHighContrast too
`)
  })

  it("compares with the tokens named, and names what it cannot write", () => {
    const settings = {
      ".vscode/settings.json": { "tokenAtlas.packages": ["acme"] },
      "node_modules/acme/t.json": { acme: number(7) },
    }
    put({
      ...settings,
      "one.json": { a: number(1), b: number("{acme}") },
      "two.json": { a: number(2) },
    })
    cli("to-figma", "one.json")
    const file = "dist/figma/default.tokens.json"
    swap(file, '"$value": 7', '"$value": 8')
    swap(file, '"$value": 1', '"$value": 3')
    expect(cli("from-figma", file, "--tokens", "./one.json")).toBe(0)
    expect(printed).toContain("a  1 → 3")
    expect(printed).toContain(
      "Not brought back, 1 token:\n  acme  node_modules/acme/t.json is not edited from here",
    )
  })

  it("reads a file only the resolver names", () => {
    put({
      "r.json": {
        version: "2025.10",
        resolutionOrder: [
          { type: "set", name: "s", sources: [{ $ref: "dist/t.json" }] },
        ],
      },
      "dist/t.json": { a: number(1) },
    })
    cli("to-figma", "--out", "figma")
    swap("figma/default.tokens.json", '"$value": 1', '"$value": 2')
    expect(cli("from-figma", "figma", "--write")).toBe(0)
    expect(JSON.parse(read("dist/t.json"))).toEqual({ a: number(2) })
  })

  it("refuses a path with no export at it", () => {
    put({ "t.json": { a: number(1) }, "empty/readme.txt": "x" })
    expect(cli("from-figma", "nope.json")).toBe(1)
    expect(complained).toContain("ENOENT")
    expect(cli("from-figma", "empty")).toBe(1)
    expect(complained).toBe("There is no .json file in empty.\n")
    expect(cli("from-figma", "t.json")).toBe(1)
    expect(complained).toBe("t.json is not a file Figma exported.\n")
  })

  it("exits 2 with no file, with both --write and --dry-run, or another's option", () => {
    expect(cli("from-figma")).toBe(2)
    expect(cli("from-figma", "x", "--write", "--dry-run")).toBe(2)
    expect(complained).toMatch(/^Pass --write or --dry-run, not both\./)
    expect(cli("to-figma", "--write")).toBe(2)
    expect(complained).toMatch(/^to-figma has no --write option\./)
    expect(cli("toString")).toBe(2)
  })
})
