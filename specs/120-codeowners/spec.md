# Spec: Own every path by default and list only what the merge lane may merge in CODEOWNERS

Issue: #120

## Overview

The owner now owns every path here by default, and `.github/CODEOWNERS` lists only the exceptions the operator's merge lane may merge without him: Markdown, `docs/`, `specs/` and the package manifest and lockfile. The last matching pattern wins. Before this change the file was the single rule `* @chrisgriffin`, which owned every path; this keeps that rule and narrows ownership by adding the five unowned exceptions after it, so a path is the owner's unless the file says the lane may merge it.

## Success criteria

The issue's `Done means` (#120), verbatim:

- [x] `.github/CODEOWNERS` gives `@chrisgriffin` every path through a first rule `* @chrisgriffin`, leaves exactly `*.md`, `/docs/`, `/specs/`, `package.json` and `package-lock.json` unowned after it, and has no other rule.
- [x] A test fails when the first rule is not `* @chrisgriffin`, the unowned rules are not exactly those five, another rule lacks `@chrisgriffin` or comes before them, or an owned path other than `*` does not exist.
- [x] The `run:` chain in `.github/workflows/build-check.yml` and `npx --yes knip@6.46.1` pass.
- [x] **Runnable:** `grep -qxF '*.md' .github/CODEOWNERS && grep -qxF 'package-lock.json' .github/CODEOWNERS` exits 0 (it exits 1 on `develop`).

## Out of scope

- How the merge lane reads this file: that lives with the operator, not in this repo.
- Any exception beyond the five the success criteria name.
