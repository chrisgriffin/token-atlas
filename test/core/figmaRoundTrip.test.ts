/**
 * Every example out to Figma's files and back: with nothing changed there,
 * nothing changes here. Once as this writes them, and once in the spelling of
 * Figma's own export: a plain number for a size, single-precision channels,
 * uppercase hex, a variable's id.
 */
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import {
  chooseSets,
  classify,
  figmaExport,
  fromFigma,
  type ThemeFile,
} from "../../src/core"

type Json = ReturnType<typeof JSON.parse>

/** `text` as Figma exports the same variables. */
function respell(text: string): string {
  let id = 0
  const variable = ({ $type, $value, $extensions }: Json): Json => {
    const extensions = {
      "com.figma.variableId": `VariableID:1:${++id}`,
      "com.figma.scopes": ["ALL_SCOPES"],
      ...$extensions,
    }
    const alias = typeof $value === "string" && $value.startsWith("{")
    if ($type === "color" && !alias)
      $value = {
        colorSpace: "srgb",
        ...$value,
        components: $value.components.map(Math.fround),
        alpha: Math.fround($value.alpha),
        hex: $value.hex.toUpperCase(),
      }
    if ($type === "dimension")
      [$type, $value] = ["number", alias ? $value : $value.value]
    if ($type === "duration" && !alias)
      $value = { value: Math.round($value.value * 1000), unit: "ms" }
    if ($type === "fontFamily") $type = "string"
    return { $type, $value, $extensions: extensions }
  }
  const walk = (node: Json): Json =>
    Object.fromEntries(
      Object.entries(node).map(([key, child]: [string, Json]) => [
        key,
        key.startsWith("$") && key !== "$root"
          ? child
          : "$value" in child
            ? variable(child)
            : walk(child),
      ]),
    )
  return JSON.stringify(walk(JSON.parse(text)), null, 2)
}

const examples = readdirSync("examples", { withFileTypes: true })
  .filter(e => e.isDirectory())
  .map(e => e.name)

describe("figma round trip", () => {
  it("has every example to send", () => {
    expect(examples.length).toBeGreaterThan(9)
  })

  it.each(examples)("%s comes back with no edit", folder => {
    const files: ThemeFile[] = readdirSync(join("examples", folder), {
      recursive: true,
      withFileTypes: true,
    })
      .filter(e => e.isFile() && e.name.endsWith(".json"))
      .map(e => join(e.parentPath, e.name))
      .map(path => ({
        uri: path.slice(`examples/${folder}/`.length),
        text: readFileSync(path, "utf8"),
      }))
    const text = (uri: string) => files.find(f => f.uri === uri)
    const kind = (k: string) => files.filter(f => classify(f.uri, f.text) === k)
    const { sets } = chooseSets(
      { tokens: kind("tokens"), resolvers: kind("resolver"), packages: [] },
      [],
      uri => text(uri)?.text,
    )
    const sent = figmaExport(sets, 16)
    expect(sent.variables).toBeGreaterThan(0)
    for (const spell of [(t: string) => t, respell]) {
      const back = sent.files.map(f => ({ uri: f.name, text: spell(f.text) }))
      const { edits, ...rest } = fromFigma(back, sets, text, 16)
      expect([...edits]).toEqual([])
      expect(rest).toEqual({ changes: [], skipped: [], notes: [] })
    }
  })
})
