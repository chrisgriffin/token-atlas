/** The release workflows are thin stubs calling chrisgriffin/workflows at develop with named secrets. */
import { describe, it, expect } from "vitest"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { dirname, join } from "node:path"

const here = dirname(fileURLToPath(import.meta.url))
const WORKFLOWS = join(here, "../../.github/workflows")

function wf(name: string): string {
  return readFileSync(join(WORKFLOWS, `${name}.yml`), "utf8")
}

/** Every line under the stub's `secrets:` key, so an extra secret on either side of a pinned one fails. */
function secretsBlock(text: string): string[] {
  const lines = text.split("\n")
  const start = lines.findIndex(line => /^ {4}secrets:$/.test(line))
  if (start === -1) return []
  const block: string[] = []
  for (const line of lines.slice(start + 1)) {
    if (!/^ {6}/.test(line)) break
    block.push(line)
  }
  return block
}

describe("sync-main-to-develop.yml — trigger stub", () => {
  it("triggers on push to main", () => {
    expect(wf("sync-main-to-develop")).toMatch(/^ {4}branches: \[main\]$/m)
  })

  it("calls the public reusable workflow at develop and names the one secret it passes", () => {
    const text = wf("sync-main-to-develop")
    expect(text).toContain(
      "uses: chrisgriffin/workflows/.github/workflows/_reusable-sync-main-to-develop.yml@develop",
    )
    expect(text).toMatch(
      /^ {4}secrets:\n {6}RELEASE_PR_TOKEN: \$\{\{ secrets\.RELEASE_PR_TOKEN \}\}$/m,
    )
    expect(text).not.toContain("secrets: inherit")
  })
})

describe("release-pr.yml — trigger stub", () => {
  it("triggers on push to develop and calls the public reusable workflow at develop by named secrets", () => {
    const text = wf("release-pr")
    expect(text).toContain("- develop")
    expect(text).toContain(
      "uses: chrisgriffin/workflows/.github/workflows/_reusable-release-pr.yml@develop",
    )
    expect(secretsBlock(text)).toEqual([
      "      RELEASE_PR_TOKEN: ${{ secrets.RELEASE_PR_TOKEN }}",
    ])
    expect(text).not.toContain("secrets: inherit")
  })

  it("grants the callee the write scopes the deleted body declared", () => {
    const text = wf("release-pr")
    expect(text).toMatch(/^ {4}permissions:\n {6}contents: write$/m)
    expect(text).toMatch(/^ {6}pull-requests: write$/m)
  })
})

describe("create-github-release.yml — trigger stub, and the publish the registries sign in", () => {
  const [release, publish] = wf("create-github-release").split(
    /^ {2}publish:$/m,
  )

  it("cuts the release through the public reusable workflow, which publishes nothing", () => {
    expect(release).toContain(
      "uses: chrisgriffin/workflows/.github/workflows/_reusable-create-github-release.yml@develop",
    )
    expect(release).not.toContain("marketplace_packages")
    expect(secretsBlock(release)).toEqual([])
  })

  it("#196 publishes from a job of this file, the only one the Marketplace's policy matches", () => {
    expect(publish).toMatch(/^ {4}steps:$/m)
    expect(publish).not.toMatch(/^ {4}uses:/m)
    expect(publish.match(/^ {6}- .*$/gm)).toHaveLength(1)
    expect(publish).toMatch(
      /^ {8}uses: chrisgriffin\/workflows\/\.github\/actions\/vscode-publish@develop$/m,
    )
  })

  it("#196 publishes the version the release job hands over, guarded by that job alone", () => {
    expect(publish).toMatch(/^ {4}needs: release$/m)
    // A condition here could skip the publish and leave the release green.
    expect(publish).not.toMatch(/^ {4}if:/m)
    expect(publish).toMatch(
      /^ {10}version: \$\{\{ needs\.release\.outputs\.version \}\}$/m,
    )
  })

  it("#143 passes only VSCE_PAT, so a stored Open VSX token cannot replace trusted publishing", () => {
    const text = wf("create-github-release")
    expect(text.match(/secrets\.\w+/g)).toEqual(["secrets.VSCE_PAT"])
    expect(publish).toMatch(/^ {10}vsce-pat: \$\{\{ secrets\.VSCE_PAT \}\}$/m)
    expect(text).not.toMatch(/ovsx.pat/i)
    expect(text).not.toContain("secrets: inherit")
  })
})
