---
status: accepted
date: 2026-11-09
---

# ADR-004: Open VSX is published by trusted publishing, not a stored token

Implemented by [#87](https://github.com/chrisgriffin/token-atlas/issues/87)
and [#143](https://github.com/chrisgriffin/token-atlas/issues/143). Since
[#196](https://github.com/chrisgriffin/token-atlas/issues/196) the grant is on
the file's own `publish` job, which runs only the shared publish action, and
no longer on the release job.

## Context

Release v1.1.0 reached the VS Code Marketplace and skipped Open VSX, and the
run was green: the shared release workflow prints `Open VSX publish skipped:
no OVSX_PAT secret, and no id-token: write` and exits 0. Open VSX kept serving
1.0.0.

The shared workflow offers two routes to Open VSX: a stored `OVSX_PAT` secret,
or trusted publishing, which trades the run's OIDC token for a short-lived
publishing token and needs `id-token: write` from the caller. The shared body
has no `permissions:` key, so the caller's grant is the whole ceiling, and this
repo's stub granted `contents: write` only. The open-vsx.org registration and
the `OVSX_PAT` question are tracked in chrisgriffin/ops#2002.

## Decision

- The `publish` job in `create-github-release.yml` grants `id-token: write`
  beside `contents: read`, with a comment saying why, so Open VSX publishes by
  trusted publishing. The release job, which runs the build, does not have it.
- The stub does not pass `OVSX_PAT`. The shared workflow prefers a stored
  token over trusted publishing, so passing it let a secret set later replace
  this route without a change here, as the v1.1.2 release did.
  `test/ci/workflow-stubs.test.ts` pins that it is absent.
- `test/ci/workflow-stub-guards.test.ts` pins the grant on the `publish` job,
  and its absence from the release job.

## Consequences

- No long-lived Open VSX token has to be created, stored or rotated.
- A release whose trusted-publishing exchange fails now goes red instead of
  green-with-a-notice, so a missing or mismatched open-vsx.org registration
  is visible on the first release after this.
- Every step of the job with the grant can request an OIDC token that Open VSX
  trusts ([workflows#31](https://github.com/chrisgriffin/workflows/issues/31)),
  and within the run that token is a publishing credential for
  `chrisgriffinio.token-atlas`. The `publish` job runs none of this repo's
  dependencies, so an install script in `npm ci` cannot reach it. What can is
  the shared action, at `develop`, and what it installs: npm, `vsce`, `ovsx`
  and their dependencies.
- Worth revisiting if Open VSX drops trusted publishing, or if the stub's
  workflow file is renamed: Open VSX matches its registration on the ID
  token's `workflow_ref`, the stub's file (chrisgriffin/workflows#22).
