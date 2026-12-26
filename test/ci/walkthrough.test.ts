/**
 * The first-run guide (`contributes.walkthroughs`, #174). VS Code checks none
 * of it: a step whose command, picture or token is gone still shows, and does
 * nothing. So everything a step names is checked here against what ships.
 */
import { describe, expect, it } from "vitest"
import { execFileSync } from "node:child_process"
import { existsSync, readFileSync } from "node:fs"
import { indexTokens, parseTokens } from "../../src/core"

const EXAMPLE = "examples/02-tiered/tokens.json"

interface Step {
  id: string
  title: string
  description: string
  media: { image: Record<string, string>; altText: string }
  completionEvents?: string[]
}
const { contributes } = JSON.parse(readFileSync("package.json", "utf8"))
const [guide] = contributes.walkthroughs as Array<{ steps: Step[] }>
const { steps } = guide
const step = (id: string) => steps.find(s => s.id === id)!

describe("the first-run guide", () => {
  it("has four steps, in the order to do them", () => {
    expect(contributes.walkthroughs).toHaveLength(1)
    expect(steps.map(s => s.title)).toEqual([
      "Open an example token file",
      "Hover a reference",
      "Rename a token",
      "Open the table",
    ])
  })

  it("links only to commands the manifest contributes, beside the guide", () => {
    const links = steps.flatMap(s =>
      [...s.description.matchAll(/\]\(([^)]+)\)/g)].map(m => m[1]),
    )
    expect(links.map(l => decodeURIComponent(l))).toEqual([
      "command:toSide:tokenAtlas.openExample",
      'command:toSide:tokenAtlas.openExample?["table"]',
    ])
    expect(
      contributes.commands.map((c: { command: string }) => c.command),
    ).toContain("tokenAtlas.openExample")
  })

  it("checks the table off however it was opened", () => {
    const [{ viewType }] = contributes.customEditors
    expect(step("openTable").completionEvents).toEqual([
      `onContext:activeCustomEditorId == ${viewType}`,
    ])
  })

  it("checks the hover and the rename off when example.ts says they were done", () => {
    const source = readFileSync("src/host/example.ts", "utf8")
    for (const [id, key] of [
      ["hoverReference", "hovered"],
      ["renameToken", "renamed"],
    ]) {
      expect(step(id).completionEvents).toEqual([
        `onContext:tokenAtlas.example.${key}`,
      ])
      expect(source).toContain(`done("${key}")`)
    }
  })

  it("names a reference and a token the example has", () => {
    const text = readFileSync(EXAMPLE, "utf8")
    const [, reference] = /``(\{[^}]+\})``/.exec(
      step("hoverReference").description,
    )!
    const [, name] = /``([\w-]+)``/.exec(step("renameToken").description)!
    const token = indexTokens(parseTokens(text)).get(`semantic.color.${name}`)
    // The cursor opens on this token, and the reference is its value.
    expect(token?.value).toBe(reference)
    // Something in the file follows the rename.
    expect(text).toContain(`"{semantic.color.${name}}"`)
  })

  it("ships the example and every picture, and describes each picture", () => {
    const pictures = steps.flatMap(s => Object.values(s.media.image))
    const files = execFileSync("npx", ["vsce", "ls", "--no-dependencies"], {
      encoding: "utf8",
      timeout: 120_000,
    }).split("\n")
    for (const file of [EXAMPLE, ...pictures]) {
      expect(existsSync(file), file).toBe(true)
      expect(files).toContain(file)
    }
    for (const { media } of steps) {
      expect(Object.keys(media.image)).toEqual([
        "dark",
        "light",
        "hc",
        "hcLight",
      ])
      expect(media.altText).not.toBe("")
    }
  })
})
