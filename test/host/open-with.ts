/** Records each `vscode.openWith` the host runs, instead of running it; every other command runs as the stand-in has it. */
import { vi } from "vitest"
import * as stub from "./vscode-stub"

export function recordOpenWith(): Array<unknown[]> {
  const openWith: Array<unknown[]> = []
  const execute = stub.commands.executeCommand
  vi.spyOn(stub.commands, "executeCommand").mockImplementation(
    async (id: string, ...args: unknown[]) => {
      if (id === "vscode.openWith") {
        openWith.push(args)
        return undefined
      }
      return execute(id, ...args)
    },
  )
  return openWith
}
