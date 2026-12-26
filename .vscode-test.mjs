// `npm run test:integration`: the extension loaded into a downloaded VS Code,
// against the small token workspace in test/integration/workspace.
import { createHash } from "node:crypto"
import { mkdirSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { defineConfig } from "@vscode/test-cli"

// A short userDataDir: VS Code binds its IPC socket inside it and macOS
// caps a socket path at 103 characters, so the default under the checkout fails
// `listen EINVAL` from a long worktree path. One per checkout, so two worktrees
// running at once never share a VS Code instance.
const checkoutHash = createHash("sha1")
  .update(import.meta.dirname)
  .digest("hex")
  .slice(0, 8)
const userDataDir = join(tmpdir(), `token-atlas-${checkoutHash}`)

// No Chat. A new profile opens with it showing, and its input takes focus. In
// a window that is not in front (behind another app, or on a locked screen) it
// never hears that it lost it, so `undo` goes to Chat instead of the test's
// editor.
mkdirSync(join(userDataDir, "User"), { recursive: true })
writeFileSync(
  join(userDataDir, "User", "settings.json"),
  JSON.stringify({ "chat.disableAIFeatures": true }),
)

export default defineConfig({
  files: "out/integration/**/*.test.js",
  workspaceFolder: "test/integration/workspace",
  // `VSCODE_VERSION=1.90.0 npm run test:integration` checks an older build.
  version: process.env.VSCODE_VERSION ?? "stable",
  // Only Token Atlas: other extensions would add noise and startup time.
  launchArgs: [
    "--disable-extensions",
    "--disable-workspace-trust",
    `--user-data-dir=${userDataDir}`,
  ],
  mocha: { ui: "bdd", timeout: 60_000 },
})
