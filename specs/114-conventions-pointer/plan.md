# Plan: Pointers to `.agents/_conventions.md` name the laid docs that now hold its rules

## Technical context

- `git grep -n "_conventions\.md" -- . ':!specs' ':!CHANGELOG.md'` finds one line, `CLAUDE.md:6`.
- That line lists spec, branch, commit, PR and the CI-stub couplings. `build.md` already holds spec, branch, PR and the couplings (§ Fleet surfaces); commits and PR bodies are `issue-filing.md` § Outbound + trail. `_conventions.md` becomes `issue-filing.md`. `README.md` and `voice.md` hold no rule the line lists, so it does not name them.

## Surfaces touched

- `CLAUDE.md` — line 6
- none else — no code, workflow, `package.json`, `.vscodeignore`, ruleset, vault note or published surface changes; no cost
