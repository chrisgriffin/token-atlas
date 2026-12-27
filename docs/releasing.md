# Releasing

A release of Token Atlas is a packaged `.vsix` extension, attached to a GitHub Release and published as `chrisgriffinio.token-atlas` to both the VS Code Marketplace and Open VSX.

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
   and then publishes the extension (below).
5. `sync-main-to-develop.yml` merges `main` back into `develop`. When the
   merge conflicts, or `develop`'s ruleset refuses the push, it opens a
   `sync/main-to-develop-*` PR instead, for a human to merge.

All three files are thin stubs calling the shared release workflows in the
public `chrisgriffin/workflows` repo. The publish is the exception:
`create-github-release.yml` has a `publish` job of its own, whose one step is
that repo's shared `vscode-publish` action.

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
- Every `./*.vsix` the package step produces is attached to the GitHub Release, and the same file is then published to two registries: the VS Code Marketplace and Open VSX (namespace `chrisgriffinio`), both by trusted publishing. The `publish` job grants `id-token: write`, so the run's OIDC token is traded for a short-lived publishing token at each registry. Open VSX uses no stored secret ([ADR-004](./adr/ADR-004-open-vsx-trusted-publishing.md)). The Marketplace has one as a fallback, `VSCE_PAT`, the only secret the file passes.
- The two publishes are independent. When the Marketplace refuses the sign-in, the run publishes with `VSCE_PAT`, stays green and carries a warning with the reason; without `VSCE_PAT`, the step fails. When Open VSX refuses it (the open-vsx.org registration is missing or does not match), the step fails. A publish that fails does not stop the other, and the step fails once both have run. A version already on a registry is a no-op, so re-running a release is safe.
- The Marketplace matches the sign-in to a Trusted Publishing policy on the `chrisgriffinio` publisher's page: repository owner `chrisgriffin`, repository `token-atlas`, workflow `create-github-release.yml`, no environment. It compares that workflow with the file the publishing job belongs to, which is why `publish` is a job of `create-github-release.yml` and not part of the reusable workflow it calls. v1.2.1 published from inside that reusable workflow and was refused (`401 The token could not be exchanged for the specified publisher`). [One run](https://github.com/chrisgriffin/token-atlas/actions/runs/52075496948) then asked from both kinds of job against the same policy: 200 from this file, 401 from the reusable workflow. Microsoft does not document the rule.
- Only the `publish` job can request the sign-in, and it runs only the shared action, with the npm, `vsce` and `ovsx` that installs. The job that runs `npm ci` and the build cannot. The policy names no branch, so a run of `create-github-release.yml` on any branch of this repo can sign in.
- `VSCE_PAT` is a global Azure DevOps personal access token, which Microsoft retires on January 27, 2027. After that a refused sign-in has no fallback, and the release run goes red, re-runs included, until the policy matches; § Manual steps says what to do. Open VSX publishing is unaffected.
- `npm run package` also packs the [rename command](./rename-command.md) as `token-atlas-cli.tgz`, and the release carries it. `esbuild.mjs` writes that package's `package.json` from the extension's, so both have one version. The file name holds no version, so `releases/latest/download/token-atlas-cli.tgz` is always the newest.
- Nothing is published to npm or GitHub Packages. The name `token-atlas` on npm is not ours yet, so no doc may say `npx token-atlas`: whoever takes the name decides what that runs.
- Because the package runs with `--no-dependencies`, `dist/extension.js` must already inline everything it needs; `esbuild.mjs`'s post-build guard is what catches a dependency that did not bundle.
- To install a release, install `chrisgriffinio.token-atlas` from the Marketplace, or from Open VSX in an editor that uses it, or download its `.vsix` and run `code --install-extension token-atlas-<version>.vsix --force`, then reload the window.
- A copy installed from a `.vsix` released before the publisher changed to `chrisgriffinio` has the id `chrisgriffin.token-atlas`. Uninstall it first (`code --uninstall-extension chrisgriffin.token-atlas`), or both copies run side by side.

## Manual steps

1. Merge the `release/next` PR. It tags the release, attaches the `.vsix` to the GitHub Release and publishes it to the Marketplace and Open VSX. Nothing is uploaded by hand while the run is green and its log says the Marketplace publish went through.
2. If the run is green but warns that trusted publishing was refused or failed, the release is out, on the stored token. Check the policy under **Trusted Publishing** on the publisher's manage page against the values above before January 27, 2027. If they are right, check that `publish` is still a job of `create-github-release.yml` itself.
3. If the Marketplace publish fails, correct the policy and re-run the failed job. If that does not work, upload that `.vsix` by hand: download `token-atlas-<version>.vsix` from the GitHub Release's assets, open the `chrisgriffinio` publisher's manage page (`https://marketplace.visualstudio.com/manage/publishers/chrisgriffinio`), choose **Update** on Token Atlas: Visual Design Token Editor, and upload the file.
4. Once a release has published to the Marketplace without that warning, the token is no longer needed: stop passing `vsce-pat` in `create-github-release.yml`, change the two tests that pin it in the same PR (`test/ci/workflow-stubs.test.ts` and `test/ci/workflow-stub-guards.test.ts`), then delete the secret under the repo's **Settings → Secrets and variables → Actions**.
