# Spec: The release docs describe Marketplace trusted publishing with the stored token as fallback

## Overview

The shared release workflow is changing how it publishes to the VS Code Marketplace ([workflows#195](https://github.com/chrisgriffin/workflows/issues/195)): this repo's `id-token: write` grant makes it try trusted publishing first, with `VSCE_PAT` as the fallback. The comments in `create-github-release.yml` and the steps in `docs/releasing.md` still say the grant is only for Open VSX and that a missing `VSCE_PAT` skips the Marketplace. They should describe what a release will do.

## Success criteria

- [ ] The comments in `create-github-release.yml` say the grant publishes to both registries, and that `VSCE_PAT` is the Marketplace fallback.
- [ ] `docs/releasing.md` says what a release does when the Marketplace refuses the sign-in, with and without `VSCE_PAT`, what to do about it, and that the token retires on January 27, 2027.
- [ ] The stub's permissions, inputs and secrets do not change.
- [ ] **Runnable:** `grep -q "fallback" .github/workflows/create-github-release.yml && grep -q "January 27, 2027" docs/releasing.md` exits 0. It exits 1 on `develop` today.
