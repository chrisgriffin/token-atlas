/** The language feature a test calls, as `register…` handed it to the stand-in. */
import * as stub from "./vscode-stub"

/** A request nobody cancels. */
export const live = { isCancellationRequested: false }

export type Fn = (...args: unknown[]) => Promise<unknown>
export const provider = (kind: string) =>
  stub.providers.find(p => p.kind === kind)!.provider as Record<string, Fn>
