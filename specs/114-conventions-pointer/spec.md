# Spec: Pointers to `.agents/_conventions.md` name the laid docs that now hold its rules

**Issue**: [#114](https://github.com/chrisgriffin/token-atlas/issues/114)

## Overview

The build loop no longer lays `.agents/_conventions.md`. Its rules moved to docs it does lay: `README.md` (authority, write-scope, dates, GitHub access, channels, decisions), `issue-filing.md` (commits, PR bodies, asking Chris) and `voice.md` (voice); spec, branch and PR rules stay in `build.md`. `CLAUDE.md` still names `_conventions.md`, so its pointer leads nowhere.

## Functional requirements

- FR-001: No live doc or comment in this repo names `_conventions.md`.
- FR-002: The pointer in `CLAUDE.md` names the laid doc that now holds each rule it lists: spec, branch, PR and the CI-stub couplings are `build.md`; commit and PR-body rules are `issue-filing.md`.

## Success criteria

- [x] No live doc or comment in this repo names the retired conventions doc; each pointer names the laid doc that now holds the rule. Spec folders, which record history, are left as they are.
- [x] **Runnable:** `git grep -n "_conventions\.md" -- . ':!specs' ':!CHANGELOG.md'` prints nothing and exits 1.

## Out of scope

- Mentions under `specs/` and in `CHANGELOG.md`, which record history.
