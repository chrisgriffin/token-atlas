/**
 * "Write Files for Figma": the workspace's tokens as files that Figma's own
 * variable importer reads, one per theme. What goes in them, and what cannot,
 * is decided in `core/figma.ts`, as it is for `token-atlas to-figma`.
 */
import * as vscode from "vscode"
import {
  chooseSets,
  describeFigmaExport,
  FIGMA_FOLDER,
  figmaExport,
  figmaInto,
  figmaSummary,
  parseResolver,
  pathFrom,
  resolverFiles,
  ThemeSetError,
  type FigmaExport,
  type ThemeFile,
} from "../core"
import {
  findPackageFiles,
  findResolverFiles,
  findTokenFiles,
  readCurrent,
} from "./workspaceIndex"

const REPORT = "Show Report"
const REVEAL = "Reveal Files"
const CHOOSE = "Choose Files…"

/** The workspace folder to work in: the only one, or the one picked. */
async function pickFolder(): Promise<vscode.Uri | undefined> {
  const folders = vscode.workspace.workspaceFolders ?? []
  if (folders.length <= 1) return folders[0]?.uri
  const picked = await vscode.window.showWorkspaceFolderPick({
    placeHolder: "Write files for Figma from which folder?",
  })
  return picked?.uri
}

/** The files under `folder`, each named by its path in it. */
const under = (
  folder: vscode.Uri,
  files: Array<{ uri: vscode.Uri; text: string }>,
): ThemeFile[] => {
  const base = `${folder.path}/`
  return files
    .filter(f => f.uri.path.startsWith(base))
    .map(f => ({ uri: f.uri.path.slice(base.length), text: f.text }))
}

async function sourcesIn(folder: vscode.Uri) {
  return {
    tokens: under(folder, await findTokenFiles()),
    resolvers: under(folder, await findResolverFiles()),
    packages: (await findPackageFiles()).map(f => ({
      uri: f.uri.path,
      text: f.text,
    })),
  }
}

/** The one resolver, the one picked of several, or null when there is none. */
async function pickResolver(
  resolvers: ThemeFile[],
): Promise<ThemeFile | null | undefined> {
  if (resolvers.length <= 1) return resolvers[0] ?? null
  const picked = await vscode.window.showQuickPick(
    resolvers.map(resolver => ({ label: resolver.uri, resolver })),
    {
      title: "Write Files for Figma",
      placeHolder: "Themes from which resolver?",
    },
  )
  return picked?.resolver
}

/** The text of each file `resolver` names, by path from `folder`. */
async function filesOf(
  folder: vscode.Uri,
  resolver: ThemeFile,
): Promise<Map<string, string>> {
  const files = new Map<string, string>()
  const parsed = parseResolver(resolver.text).resolver
  for (const path of parsed ? resolverFiles(parsed) : []) {
    const uri = pathFrom(resolver.uri, path)
    const text = await readCurrent(vscode.Uri.joinPath(folder, uri))
    if (text !== undefined) files.set(uri, text)
  }
  return files
}

/** The `.tokens.json` files already in `target`. */
async function filesIn(target: vscode.Uri): Promise<Map<string, string>> {
  const files = new Map<string, string>()
  let entries: [string, vscode.FileType][] = []
  try {
    entries = await vscode.workspace.fs.readDirectory(target)
  } catch {
    /* not there yet */
  }
  // Read whole: the size cap is for a scan, and this writes files over it.
  for (const [name, type] of entries)
    if (name.endsWith(".tokens.json") && !(type & vscode.FileType.Directory)) {
      const uri = vscode.Uri.joinPath(target, name)
      const bytes = await vscode.workspace.fs.readFile(uri)
      files.set(name, Buffer.from(bytes).toString("utf8"))
    }
  return files
}

/** Write the files, from those `named` or by the resolver or from every token file. */
async function write(
  folder: vscode.Uri,
  named: string[],
  resolver: ThemeFile | null,
): Promise<{ result: FigmaExport; into: string; target: vscode.Uri }> {
  const settings = vscode.workspace.getConfiguration("tokenAtlas", folder)
  const into = settings.get<string>("figmaFolder") || FIGMA_FOLDER
  const rem = settings.get<number>("rootFontSize") ?? 16
  const read = resolver ? await filesOf(folder, resolver) : new Map()
  const { sets, unused } = chooseSets(await sourcesIn(folder), named, path =>
    read.get(path),
  )
  const target = vscode.Uri.joinPath(folder, into)
  const result = figmaInto(
    figmaExport(sets, rem > 0 ? rem : 16),
    into,
    await filesIn(target),
    unused,
  )
  for (const { name, text } of result.files)
    await vscode.workspace.fs.writeFile(
      vscode.Uri.joinPath(target, name),
      Buffer.from(text, "utf8"),
    )
  return { result, into, target }
}

export function registerFigma(context: vscode.ExtensionContext): void {
  const report = vscode.window.createOutputChannel("Token Atlas: Figma")

  const run = async (
    folder: vscode.Uri,
    named: string[],
    resolver: ThemeFile | null,
  ): Promise<void> => {
    try {
      const { result, into, target } = await write(folder, named, resolver)
      report.replace(describeFigmaExport(result, into))
      const out = new Set(result.left.map(l => l.token)).size
      const older = result.stale.join(", ")
      const answer = await vscode.window.showInformationMessage(
        [
          `${figmaSummary(result)}, in ${into}.`,
          ...(out ? [`Left out: ${out}, listed in the report.`] : []),
          ...(older ? [`From an earlier run, not for Figma: ${older}.`] : []),
        ].join(" "),
        REVEAL,
        REPORT,
      )
      if (answer === REPORT) report.show()
      if (answer === REVEAL)
        await vscode.commands.executeCommand(
          "revealFileInOS",
          vscode.Uri.joinPath(target, result.files[0].name),
        )
    } catch (err) {
      if (!(err instanceof ThemeSetError)) throw err
      const { tokens } = await sourcesIn(folder)
      // Which files to use is the one thing a person can settle from here.
      const choose = !resolver && !named.length && tokens.length > 1
      const answer = await vscode.window.showErrorMessage(
        err.message,
        ...(choose ? [CHOOSE] : []),
      )
      if (answer !== CHOOSE) return
      const picked = await vscode.window.showQuickPick(
        tokens.map(f => ({ label: f.uri })),
        {
          canPickMany: true,
          title: "Write Files for Figma",
          placeHolder: "Which files hold the tokens to write?",
        },
      )
      if (picked?.length)
        await run(
          folder,
          picked.map(p => p.label),
          null,
        )
    }
  }

  context.subscriptions.push(
    report,
    vscode.commands.registerCommand("tokenAtlas.writeFigmaFiles", async () => {
      const folder = await pickFolder()
      if (!folder) return
      const { resolvers } = await sourcesIn(folder)
      const resolver = await pickResolver(resolvers)
      if (resolver === undefined) return
      await run(folder, resolver ? [resolver.uri] : [], resolver)
    }),
  )
}
