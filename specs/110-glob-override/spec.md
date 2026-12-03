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
- [ ] after-merge, **Runnable:** `gh run list --repo chrisgriffin/token-atlas --branch develop --limit 30 --json displayTitle,conclusion --jq '[.[] | select(.displayTitle | startswith("npm_and_yarn in /. for glob"))][0].conclusion'` prints `success` (prints `failure` today).
- [x] token-atlas's own CI (`npm run verify` or its equivalent) is green on the change that fixes it.

## Out of scope

- The remaining `npm audit` findings under other packages; not part of this issue.
