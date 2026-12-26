// One-off Windows check of the token-atlas command. Prints; never fails the job.
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, chmodSync, symlinkSync, realpathSync } from "node:fs"
import { join, resolve, parse } from "node:path"; import { tmpdir } from "node:os"; import { spawnSync } from "node:child_process"
const BIN = resolve("dist/cli/token-atlas.js")
const TOKENS = ['{', '  "color": {', '    "$type": "color",', '    "ink": {', '      "$value": "#000"', '    },', '    "b": { "$value": "{color.ink}" }', '  }', '}', ''].join("\r\n")
const make = () => { const root = realpathSync.native(mkdtempSync(join(tmpdir(), "ta-"))); for (const d of ["repo/.vscode", "repo/tokens", "repo/css"]) mkdirSync(join(root, d), { recursive: true }); const r = join(root, "repo"); writeFileSync(join(r, "tokens/a.tokens.json"), TOKENS); writeFileSync(join(r, "tokens/b.tokens.json"), TOKENS); writeFileSync(join(r, "css/app.css"), ".a { color: var(--color-ink); }\r\n"); return r }
const run = (cwd, ...a) => { const r = spawnSync(process.execPath, [BIN, "rename", "color.ink", "text", ...a], { cwd, encoding: "utf8" }); return `${r.status} ${(r.stdout + r.stderr).trim().split(/\r?\n/).slice(0, 4).join(" | ")}` }
const say = (what, got) => console.log(`${what}: ${got}`)
const flip = p => p[1] === ":" ? (p[0] === p[0].toUpperCase() ? p[0].toLowerCase() : p[0].toUpperCase()) + p.slice(1) : p
let r = make(); say("--file with backslashes", run(r, "--file", "tokens\\a.tokens.json"))
r = make(); say("--file .\\ from a subfolder", run(join(r, "tokens"), "--cwd", r, "--file", ".\\a.tokens.json"))
r = make(); say("--file absolute", run(r, "--file", join(r, "tokens", "a.tokens.json")))
r = make(); say("--file absolute, other drive case", run(r, "--file", flip(join(r, "tokens", "a.tokens.json"))))
r = make(); say("--file in another case", run(r, "--file", "Tokens/A.tokens.json"))
r = make(); say("--cwd other drive case, --all", run(parse(r).root, "--cwd", flip(r), "--all"))
r = make(); say("--dry-run --all", run(r, "--all", "--dry-run"))
r = make(); run(r, "--all"); say("bare LF written", (["tokens/a.tokens.json", "css/app.css"].map(f => (readFileSync(join(r, f), "utf8").match(/(?<!\r)\n/g) ?? []).length)).join())
r = make(); writeFileSync(join(r, ".vscode/settings.json"), "\uFEFF{}"); say("settings.json with a byte order mark", run(r, "--all"))
r = make(); writeFileSync(join(r, ".vscode/settings.json"), '{"tokenAtlas.packages":["@acme/tokens"]}'); mkdirSync(join(r, "..", "node_modules/@acme/tokens"), { recursive: true }); writeFileSync(join(r, "../node_modules/@acme/tokens/t.json"), '{"pkg":{"x":{"$type":"number","$value":1}}}'); say("package above the folder", run(r, "--all"))
{ const x = spawnSync(process.execPath, [BIN, "rename", "pkg.x", "y"], { cwd: r, encoding: "utf8" }); say("a package's token is refused", `${x.status} ${(x.stdout + x.stderr).trim()}`) }
r = make(); mkdirSync(join(r, "real-pkg")); writeFileSync(join(r, "real-pkg/t.json"), '{"pkg":{"x":{"$type":"number","$value":1}}}'); mkdirSync(join(r, "node_modules/@acme"), { recursive: true }); symlinkSync(join(r, "real-pkg"), join(r, "node_modules/@acme/tokens"), "junction"); writeFileSync(join(r, ".vscode/settings.json"), '{"tokenAtlas.packages":["@acme/tokens"]}'); say("package linked by a junction", run(r, "--all"))
r = make(); chmodSync(join(r, "tokens/b.tokens.json"), 0o444); say("one file read-only", run(r, "--all")); say("the other file untouched", readFileSync(join(r, "tokens/a.tokens.json"), "utf8") === TOKENS)
