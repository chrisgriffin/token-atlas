/** The release and Evaluator workflows are thin stubs calling chrisgriffin/workflows at develop with named secrets. */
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

describe("create-github-release.yml — trigger stub", () => {
  it("passes both registry tokens by name: VSCE_PAT for the Marketplace, OVSX_PAT for Open VSX", () => {
    const text = wf("create-github-release")
    expect(text).toContain(
      "uses: chrisgriffin/workflows/.github/workflows/_reusable-create-github-release.yml@develop",
    )
    expect(text).toMatch(
      /^ {4}secrets:\n {6}VSCE_PAT: \$\{\{ secrets\.VSCE_PAT \}\}\n {6}OVSX_PAT: \$\{\{ secrets\.OVSX_PAT \}\}$/m,
    )
    expect(text).not.toContain("secrets: inherit")
  })
})

describe("evaluator-gate.yml — trigger stub", () => {
  it("#130 passes the loop App's secrets by name, and no person's token", () => {
    const text = wf("evaluator-gate")
    expect(text).toContain(
      "uses: chrisgriffin/workflows/.github/workflows/_reusable-evaluator-gate.yml@develop",
    )
    expect(secretsBlock(text).filter(line => !/^\s*#/.test(line))).toEqual([
      "      EVALUATOR_FIRE_TOKEN: ${{ secrets.EVALUATOR_FIRE_TOKEN }}",
      "      AUTOFIX_FIRE_TOKEN: ${{ secrets.AUTOFIX_FIRE_TOKEN }}",
      "      LOOP_APP_ID: ${{ secrets.LOOP_APP_ID }}",
      "      LOOP_APP_PRIVATE_KEY: ${{ secrets.LOOP_APP_PRIVATE_KEY }}",
    ])
    expect(text).not.toContain("secrets: inherit")
  })
})
