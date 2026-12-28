/** Each workflow is a thin stub calling a reusable workflow in chrisgriffin/workflows; these pin the guards and grants that must live in the stub itself. */
import { describe, it, expect } from "vitest"
import { readdirSync, readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { dirname, join } from "node:path"
import { isWorkflowFile } from "./workflows"

const here = dirname(fileURLToPath(import.meta.url))
const WORKFLOWS = join(here, "../../.github/workflows")

const FILES = readdirSync(WORKFLOWS).filter(isWorkflowFile)

/** A workflow by bare name (`build-check`, read as `.yml`) or by file name. */
function wf(name: string): string {
  const file = isWorkflowFile(name) ? name : `${name}.yml`
  return readFileSync(join(WORKFLOWS, file), "utf8")
}

/** The stub's jobs, comments stripped. */
function job(name: string): string {
  return wf(name)
    .split(/\njobs:\n/)[1]
    .split("\n")
    .filter(line => !line.trim().startsWith("#"))
    .join("\n")
}

describe("stub permissions — a called workflow cannot elevate past its caller", () => {
  it("claude-mention grants what the 👀 reaction ack needs, at the workflow level", () => {
    expect(wf("claude-mention")).toMatch(
      /^permissions:\n {2}issues: write\n {2}pull-requests: write$/m,
    )
  })

  it("sync-main-to-develop grants the push and the conflict-path PR", () => {
    const text = job("sync-main-to-develop")
    expect(text).toMatch(/^ {6}contents: write$/m)
    expect(text).toMatch(/^ {6}pull-requests: write$/m)
  })

  it("create-github-release grants contents: write for the release + tag", () => {
    expect(job("create-github-release")).toMatch(/^ {6}contents: write$/m)
  })

  it("#87 create-github-release's publish job grants id-token: write so both registries publish by trusted publishing", () => {
    expect(job("create-github-release")).toMatch(
      /^ {2}publish:\n(?: {4}.*\n)* {4}permissions:\n {6}contents: read\n {6}id-token: write\n {4}steps:/m,
    )
  })

  it("#196 the job that builds the extension cannot request that sign-in", () => {
    const text = job("create-github-release")
    expect(text).toMatch(/^ {4}permissions:\n {6}contents: write\n {4}uses:/m)
    expect(text.match(/id-token/g)).toHaveLength(1)
  })

  it("build-check grants contents + the packages read its callee requires", () => {
    const text = job("build-check")
    expect(text).toMatch(/^ {6}contents: read\n {6}packages: read$/m)
    expect(text).not.toContain("write")
  })
})

describe("stub guards — the `if:` has to fire before the call, not inside it", () => {
  it("claude-mention has no bot-sender or @claude guard of its own — that's the callee's job now", () => {
    expect(job("claude-mention")).not.toContain("if:")
  })

  it("create-github-release fires on a merged PR and leaves the branch policy to the called workflow", () => {
    const text = job("create-github-release")
    expect(text).toContain("github.event.pull_request.merged == true")

    expect(text).not.toContain("startsWith(github.event.pull_request.head.ref")
  })

  it("build-check skips drafts, on push always runs", () => {
    const text = job("build-check")
    expect(text).toContain(
      "github.event_name == 'push' || github.event.pull_request.draft == false",
    )
  })

  it("build-check fires on ready_for_review — the guard above is only safe with this", () => {
    expect(wf("build-check")).toContain(
      "types: [opened, synchronize, reopened, ready_for_review]",
    )
  })
})

describe("the stubs this repo carries", () => {
  // #145: the loop App's webhook starts the Evaluator gate, so no stub here does.
  it("are exactly these five", () => {
    expect([...FILES].sort()).toEqual([
      "build-check.yml",
      "claude-mention.yml",
      "create-github-release.yml",
      "release-pr.yml",
      "sync-main-to-develop.yml",
    ])
  })
})

describe("every stub calls the public workflows repo at develop, by named secrets", () => {
  for (const file of FILES) {
    // #124: chrisgriffin/workflows cuts no releases, so there is no tag to pin.
    it(`${file} uses chrisgriffin/workflows@develop, not a private repo or a tag`, () => {
      const text = readFileSync(join(WORKFLOWS, file), "utf8")
      expect(text).toMatch(
        /^ {4}uses: chrisgriffin\/workflows\/\.github\/workflows\/_reusable-[a-z-]+\.yml@develop$/m,
      )
      expect(text).not.toMatch(/^ {4}uses: (?!chrisgriffin\/workflows\/)/m)
      expect(text).not.toMatch(/@v\d+$/m)
    })

    it(`${file} passes secrets by name, never inherit`, () => {
      const text = job(file)
      expect(text).not.toContain("secrets: inherit")
      // To a reusable workflow, or to an action's input.
      expect(text).toMatch(
        /^(?: {4}secrets:\n {6}[A-Z_]+| {8}with:\n(?: {10}.*\n)* {10}[a-z-]+): \$\{\{ secrets\.[A-Z_]+ \}\}$/m,
      )
    })
  }
})

/**
 * `build-check.yml` and a second workflow, `ci.yml`, once ran the same gate —
 * checkout, Node 20, `npm ci`, format:check, typecheck, test, build — under two
 * job names, `build` and `check`, both firing on every `pull_request`. Every PR
 * was billed twice for identical work for as long as that lasted. ci.yml is
 * gone and the `check` entry came off the ruleset with it; these assertions are
 * what stops a second copy growing back, and what pins the two halves the
 * ruleset actually depends on.
 */
describe("build-check is this repo's one CI gate", () => {
  it("carries the whole gate chain into the called workflow", () => {
    const text = job("build-check")
    const lines = text.split("\n").map(line => line.trim())
    for (const command of [
      "npm run format:check",
      "npm run lint",
      "npm run typecheck",
      "npm test",
      "npm run build",
      "xvfb-run -a npm run test:integration",
      "npm run build:production",
      "npm run package",
    ]) {
      expect(lines, `gate chain is missing \`${command}\``).toContain(command)
    }
  })

  it("reports as build / ci — no mirror job, the ruleset requires the two-part name directly", () => {
    const text = job("build-check")
    expect(text).toMatch(/^ {2}build:$/m)
    expect(text).toContain("uses: chrisgriffin/workflows")
    expect(text).not.toContain("needs: call")
    const ids = [...text.matchAll(/^ {2}([\w-]+):$/gm)].map(m => m[1])
    expect(ids).toEqual(["build"])
  })

  it("is the only workflow that runs the gate", () => {
    const duplicates = FILES.filter(
      file =>
        file !== "build-check.yml" &&
        readFileSync(join(WORKFLOWS, file), "utf8").includes(
          "npm run typecheck",
        ),
    )
    expect(
      duplicates,
      "a second workflow runs the same gate — that is the ci.yml duplication again",
    ).toEqual([])
  })
})
