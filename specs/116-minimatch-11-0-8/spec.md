# Spec: Every locked minimatch is at or past 11.0.8

## Overview

Dependabot alert 89 (minimatch `escape()`, `>=7.4.0 <=11.0.7`) stays open and the scheduled npm update job fails on `develop`, because the `minimatch@>=7 <12` override asks for `^11.0.1` and every copy locks at 11.0.7. Issue: #116.

## Success criteria

- [x] No locked minimatch copy sits in 7.0.0 up to 11.0.8. **Runnable:** `npx vitest run test/ci/security-overrides.test.ts` exits 0 (it fails on `develop`, whose lockfile carries minimatch 11.0.7).
- [x] `npm audit` reports no minimatch advisory, and lint, typecheck, format and tests pass.
