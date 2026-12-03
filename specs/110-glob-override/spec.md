# Spec: Dependabot glob update: the scheduled npm update job fails on develop

**Issue**: [#110](https://github.com/chrisgriffin/token-atlas/issues/110)

## Overview

Dependabot's security update for `glob` (GHSA-qxr8-q827-836c, vulnerable `>=13.0.5 <=14.0.5`, patched in 14.0.6) fails because the `overrides` entry added in #92, `"glob@>=9 <15": "^14.0.2"`, locks every copy at 14.0.4. Dependabot cannot move an overridden copy, and its only other path downgrades `@vscode/test-cli`, so the job ends in `security_update_not_possible`. The fix raises that override's floor to `^14.0.6`, the lowest patched version, so the lockfile resolves a patched `glob` and the advisory has nothing left to update.

## Functional requirements

- FR-001: `package.json` `overrides` lift every `glob` copy in `>=9 <15` to `^14.0.6`; `package-lock.json` resolves no `glob` below 14.0.6.
- FR-002: `test/ci/security-overrides.test.ts` fails on a lockfile holding any `glob` copy in `[9.0.0, 14.0.6)`, the union of `glob`'s advisories Dependabot reported.

## Success criteria

- [ ] after-merge: Dependabot's `npm_and_yarn in /. for glob` update job on token-atlas `develop` finishes green on its next scheduled run, and either opens its bump PR or reports that nothing needs updating.
- [ ] after-merge: The daily health check stops reporting this update for token-atlas.
- [x] **Runnable:** `npm audit --json | jq '[.vulnerabilities | keys[] | select(. == "glob")] | length'` prints `0` (prints `1` on `develop` before this change).
- [x] token-atlas's own CI (`npm run verify` or its equivalent) is green on the change that fixes it.

Measurement correction (PR #111, Evaluator round 0): the Runnable line first read the newest `npm_and_yarn in /. for glob` run on `develop` and expected `success`. With no `.github/dependabot.yml`, that job is a security update only and runs while an alert is open; once this change leaves no `glob` copy in range the alert closes and no new run starts, so that query would keep printing `failure`, then `null`, and could never pass. The Runnable now checks the outcome the fix produces, as #92 did (`specs/92-minimatch-overrides/spec.md`); the Dependabot run stays as the plain after-merge criterion above.

## Out of scope

- The remaining `npm audit` findings under other packages; not part of this issue.
