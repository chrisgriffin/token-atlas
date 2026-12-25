/** Entry of the `token-atlas` command, bundled to `dist/cli/token-atlas.js`. */
import { run } from "./rename"

process.exitCode = run(
  process.argv.slice(2),
  process.cwd(),
  text => process.stdout.write(text),
  text => process.stderr.write(text),
)
