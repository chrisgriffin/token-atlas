import esbuild from "esbuild"
import { copyFileSync, readFileSync, writeFileSync } from "node:fs"

const production = process.argv.includes("--production")
const watch = process.argv.includes("--watch")
const integration = process.argv.includes("--integration")
const manifest = JSON.parse(readFileSync("package.json", "utf8"))

/** @type {import('esbuild').BuildOptions} */
const common = {
  bundle: true,
  sourcemap: !production,
  minify: production,
  logLevel: "info",
}

/** Extension host bundle (runs in Node, has access to the `vscode` module). */
const extensionConfig = {
  ...common,
  entryPoints: ["src/extension.ts"],
  outfile: "dist/extension.js",
  platform: "node",
  format: "cjs",
  target: "node20",
  external: ["vscode"],
  // Prefer ESM entry points so dual-package deps (e.g. jsonc-parser, whose
  // "main" is a UMD bundle esbuild can't inline) get statically bundled.
  // Without this the bundle keeps runtime `require("./impl/...")` calls that
  // fail once node_modules isn't shipped (--no-dependencies). See the guard below.
  mainFields: ["module", "main"],
}

/**
 * Integration tests (run by `vscode-test` inside a real VS Code). They reach
 * the extension only through `vscode` and its activate() return value, so
 * nothing from `src/` is bundled into them.
 */
const integrationConfig = {
  ...common,
  entryPoints: ["test/integration/*.test.ts"],
  outdir: "out/integration",
  platform: "node",
  format: "cjs",
  target: "node20",
  external: ["vscode"],
}

/** The `token-atlas` command: one file, run by Node outside the editor. */
const cliConfig = {
  ...common,
  entryPoints: ["src/cli/main.ts"],
  outfile: "dist/cli/token-atlas.js",
  platform: "node",
  format: "cjs",
  target: "node20",
  mainFields: ["module", "main"],
  banner: { js: "#!/usr/bin/env node" },
  define: {
    "process.env.TOKEN_ATLAS_VERSION": JSON.stringify(manifest.version),
  },
}

/** Webview bundle (runs in a browser sandbox inside the editor). */
const webviewConfig = {
  ...common,
  entryPoints: ["src/webview/index.tsx"],
  outfile: "dist/webview.js",
  platform: "browser",
  format: "iife",
  target: "es2020",
  jsx: "automatic",
  define: {
    "process.env.NODE_ENV": production ? '"production"' : '"development"',
  },
}

async function run() {
  if (watch) {
    const ctxExt = await esbuild.context(extensionConfig)
    const ctxWeb = await esbuild.context(webviewConfig)
    const ctxCli = await esbuild.context(cliConfig)
    await Promise.all([ctxExt.watch(), ctxWeb.watch(), ctxCli.watch()])
    console.log("[token-atlas] watching for changes…")
  } else {
    await Promise.all([
      esbuild.build(extensionConfig),
      esbuild.build(webviewConfig),
      esbuild.build(cliConfig),
      ...(integration ? [esbuild.build(integrationConfig)] : []),
    ])
    assertSelfContained("dist/extension.js")
    assertSelfContained("dist/cli/token-atlas.js")
    writeCliPackage()
    console.log("[token-atlas] build complete.")
  }
}

/**
 * The rest of the npm package the command is packed as, beside its bundle.
 * Written from the extension's manifest, so there is one version to bump.
 */
function writeCliPackage() {
  const { version, license, author, repository, bugs, homepage } = manifest
  const bin = { "token-atlas": "token-atlas.js" }
  writeFileSync(
    "dist/cli/package.json",
    JSON.stringify(
      {
        name: "token-atlas",
        version,
        description:
          "Rename a design token across DTCG token files, resolvers and code, and take tokens to Figma variables and back.",
        keywords: ["design tokens", "dtcg", "w3c", "rename", "figma", "cli"],
        license,
        author,
        repository,
        bugs,
        homepage,
        bin,
        files: Object.values(bin),
        engines: { node: ">=20.17" },
      },
      null,
      2,
    ) + "\n",
  )
  copyFileSync("docs/command-line.md", "dist/cli/README.md")
  copyFileSync("LICENSE", "dist/cli/LICENSE")
}

/**
 * Guard against the bundle keeping unresolved relative module references.
 * We ship with `vsce package --no-dependencies`, so the extension bundle must
 * be fully self-contained — any leftover `"./impl/..."`-style path means a dep
 * wasn't inlined and the extension will fail to activate at runtime.
 */
function assertSelfContained(file) {
  const code = readFileSync(file, "utf8")
  const leftover = code.match(/["'`]\.\/[A-Za-z0-9_./-]+["'`]/g)
  if (leftover && leftover.length) {
    const unique = [...new Set(leftover)].slice(0, 10).join(", ")
    throw new Error(
      `${file} contains unbundled relative module references (${unique}). ` +
        `A dependency was not inlined — check mainFields / the dependency's package exports.`,
    )
  }
}

run().catch(err => {
  console.error(err)
  process.exit(1)
})
