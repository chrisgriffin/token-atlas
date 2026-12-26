/** `.vscode-test.mjs` gives the integration run a VS Code profile of its own; this pins what that profile must turn off. */
import { expect, it } from "vitest"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import config from "../../.vscode-test.mjs"

// In a window without focus, Chat's input keeps the focus it took at startup
// and receives the undo a test sends to its own editor.
it("#186 the integration run's profile has no Chat input to take a test's undo", () => {
  const flag = "--user-data-dir="
  const { launchArgs } = config as { launchArgs: string[] }
  const profile = launchArgs.find(arg => arg.startsWith(flag))!
  const settings = join(profile.slice(flag.length), "User", "settings.json")
  expect(JSON.parse(readFileSync(settings, "utf8"))).toEqual({
    "chat.disableAIFeatures": true,
  })
})
