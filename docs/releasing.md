# Releasing

A release of Token Atlas is a packaged `.vsix` extension, attached to a GitHub Release and published as `chrisgriffinio.token-atlas` to both the VS Code Marketplace and Open VSX. From 2026-12-01 the Marketplace copy is uploaded by hand (§ Manual steps).

## How a release happens

1. Work merges into `develop` through a PR.
2. Every push to `develop` runs `release-pr.yml`. It computes the next
   version from the Conventional Commits since the last `vX.Y.Z` tag,
   updates `package.json` and `CHANGELOG.md`, and keeps one rolling
   `release/next` PR into `main` up to date. A push that only merges `main`
   back into `develop` has nothing to release and changes nothing.
3. A human merges `release/next` into `main`. That merge is the release.
4. The merge runs `create-github-release.yml`, which tags `vX.Y.Z` and
   creates the GitHub Release from that version's `CHANGELOG.md` entry,
   along with anything this repo builds or publishes (below).
5. `sync-main-to-develop.yml` merges `main` back into `develop`. When the
   merge conflicts, or `develop`'s ruleset refuses the push, it opens a
   `sync/main-to-develop-*` PR instead, for a human to merge.

All three files are thin stubs calling the shared release workflows in the
public `chrisgriffin/workflows` repo.

## Versioning

- `feat` is a minor bump; `fix`, `perf` and every other type are a patch; a
  `type!:` subject or a `BREAKING CHANGE:` footer is a major, or a minor
  while the version is below `1.0.0`.
- Tags are bare `vX.Y.Z`.
- `release-pr.yml` pushes and opens the release PR with `RELEASE_PR_TOKEN`,
  a personal access token, because GitHub starts no workflows for events
  created by the built-in `GITHUB_TOKEN`: without it, the release PR's
  checks never run on their own.

## Hotfixes

A hotfix is only a change Chris calls a hotfix. It branches off `main` as
`hotfix/<name>`, opens its PR into `main`, and bumps the patch version and
adds its `CHANGELOG.md` entry in that same PR, because it never passes
through `release-pr.yml`. Merging it runs steps 4 and 5 above.

## What this repo ships

- `create-github-release.yml` runs `npm ci && npm run build && npm run package`, so the release builds the extension bundle and then packages it with `vsce package --no-dependencies --githubBranch main`.
- The release is not the first place that production build and packaging run: every PR's `build-check.yml` gate already runs `npm run build:production` and `npm run package` on the tree being merged ([`testing.md`](./testing.md)), so the minified bundle has passed the self-contained guard and a `.vsix` has been produced before `release/next` merges.
- `--githubBranch main` points the README's relative links and screenshots at `main`, so the listing shows what was released rather than whatever is on `develop`. The screenshots are not in the `.vsix`; the listing loads them from GitHub.
- Every `./*.vsix` the package step produces is attached to the GitHub Release, and the same file is then published to two registries: the VS Code Marketplace with the `VSCE_PAT` secret, and Open VSX (namespace `chrisgriffinio`) by trusted publishing. `create-github-release.yml` grants `id-token: write`, so the run's OIDC token is traded for a short-lived Open VSX publishing token and no stored secret is needed ([ADR-004](./adr/ADR-004-open-vsx-trusted-publishing.md)). It still passes `VSCE_PAT` and `OVSX_PAT` by name; an `OVSX_PAT` secret, if one is ever set, is used instead of trusted publishing.
- The two publishes are independent. The Marketplace is skipped with a notice in the run log when `VSCE_PAT` is missing, and Open VSX still publishes. A trusted-publishing exchange that fails (the open-vsx.org registration is missing or does not match) fails the step rather than skipping. A publish that fails does not stop the other, and the step fails once both have run. A version already on a registry is a no-op, so re-running a release is safe.
- Microsoft retires global Azure DevOps personal access tokens on 2026-12-01, and `VSCE_PAT` is one. From that date the Marketplace gets each release's `.vsix` by a manual upload instead (§ Manual steps). The run skips the Marketplace with a notice and still finishes green only once the `VSCE_PAT` repo secret is deleted: while the retired token is still set, `vsce publish` fails and the release run goes red on every release, re-runs included. Open VSX publishing is unaffected.
- `npm run package` also packs the [`token-atlas` command](./command-line.md) as `token-atlas-cli.tgz`, and the release carries it. `esbuild.mjs` writes that package's `package.json` from the extension's, so both have one version. The file name holds no version, so `releases/latest/download/token-atlas-cli.tgz` is always the newest.
- Nothing is published to npm or GitHub Packages. The name `token-atlas` on npm is not ours yet, so no doc may say `npx token-atlas`: whoever takes the name decides what that runs.
- Because the package runs with `--no-dependencies`, `dist/extension.js` must already inline everything it needs; `esbuild.mjs`'s post-build guard is what catches a dependency that did not bundle.
- To install a release, install `chrisgriffinio.token-atlas` from the Marketplace, or from Open VSX in an editor that uses it, or download its `.vsix` and run `code --install-extension token-atlas-<version>.vsix --force`, then reload the window.
- A copy installed from a `.vsix` released before the publisher changed to `chrisgriffinio` has the id `chrisgriffin.token-atlas`. Uninstall it first (`code --uninstall-extension chrisgriffin.token-atlas`), or both copies run side by side.

## Manual steps

1. Merge the `release/next` PR. It tags the release, attaches the `.vsix` to the GitHub Release and publishes it to Open VSX, and to the Marketplace until 2026-12-01.
2. On 2026-12-01, delete the `VSCE_PAT` secret under the repo's **Settings → Secrets and variables → Actions**. The release run skips the Marketplace only when that secret is empty; a retired token still set fails the publish and turns every release run red.
3. From 2026-12-01, upload that `.vsix` to the Marketplace by hand: download `token-atlas-<version>.vsix` from the GitHub Release's assets, open the `chrisgriffinio` publisher's manage page (`https://marketplace.visualstudio.com/manage/publishers/chrisgriffinio`), choose **Update** on Token Atlas, and upload the file. The release run cannot do it: the Marketplace token it used is a global PAT, retired that day.
