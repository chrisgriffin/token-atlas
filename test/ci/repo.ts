/** The repo root and a reader for a file in it, shared by the tests that read repo files. */
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { dirname, join } from "node:path"

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..")
export const read = (path: string) => readFileSync(join(ROOT, path), "utf8")
