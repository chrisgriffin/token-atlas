/**
 * The `token-atlas` command as it is packed: built the way a release builds
 * it, holding its one file and nothing to install, and attached to the release
 * under the name its docs link to.
 */
import { beforeAll, describe, expect, it } from "vitest"
import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { dirname, join } from "node:path"

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..")
const read = (path: string) => readFileSync(join(ROOT, path), "utf8")
const exec = (command: string, ...args: string[]) =>
  execFileSync(command, args, { cwd: ROOT, encoding: "utf8", timeout: 60_000 })
const root = JSON.parse(read("package.json"))
const ASSET = "token-atlas-cli.tgz"

describe("the token-atlas command's package", () => {
  beforeAll(() => exec("node", "esbuild.mjs", "--production"), 60_000)

  it("holds the bundle, its readme and the license, with nothing to install", () => {
    const packed = JSON.parse(
      exec("npm", "pack", "./dist/cli", "--dry-run", "--json"),
    )
    // npm 12 keys the list by package name; earlier versions print an array.
    const [{ files }] = Object.values(packed) as [{ files: { path: string }[] }]
    expect(files.map(f => f.path).sort()).toEqual([
      "LICENSE",
      "README.md",
      "package.json",
      "token-atlas.js",
    ])
    const manifest = JSON.parse(read("dist/cli/package.json"))
    expect(manifest.version).toBe(root.version)
    expect(manifest).not.toHaveProperty("dependencies")
  })

  it("runs from its one file and knows its version", () => {
    expect(exec("node", "dist/cli/token-atlas.js", "--version")).toBe(
      `${root.version}\n`,
    )
  })

  it("is attached to the release under the name the docs link to", () => {
    expect(root.scripts.package).toContain(ASSET)
    expect(read(".github/workflows/create-github-release.yml")).toMatch(
      new RegExp(`release_assets: .*\\./${ASSET}$`, "m"),
    )
    expect(read("docs/rename-command.md")).toContain(
      `/releases/latest/download/${ASSET} rename`,
    )
  })

  it("has a readme whose links work outside the repo", () => {
    const links = [...read("docs/rename-command.md").matchAll(/\]\(([^)]+)\)/g)]
    expect(links.map(m => m[1]).filter(l => !/^https:/.test(l))).toEqual([])
  })
})
