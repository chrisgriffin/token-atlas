/**
 * Tokens to Figma and back, as files. "Write Files for Figma" writes what
 * Figma's own variable importer reads, one file per theme; "Bring Changes Back
 * from Figma" compares what Figma exported with the token files, and shows the
 * changes in a list to choose from. What goes in a file, and what changed, is
 * decided in `core/figma.ts` and `core/fromFigma.ts`, as it is for `token-atlas`.
 */
import * as vscode from "vscode"
import {
  chooseSets,
  describeFigmaExport,
  describeFigmaReturn,
  editsByFile,
  FIGMA_FOLDER,
  figmaExport,
  figmaInto,
  figmaSummary,
  fromFigma,
  isInstalled,
  parseResolver,
  pathFrom,
  resolverFiles,
  ThemeSetError,
  type ThemeFile,
  type ThemeSet,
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
async function pickFolder(
  placeHolder: string,
): Promise<vscode.Uri | undefined> {
  const folders = vscode.workspace.workspaceFolders ?? []
  if (folders.length <= 1) return folders[0]?.uri
  const picked = await vscode.window.showWorkspaceFolderPick({ placeHolder })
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
    .map(f => ({
      uri: f.uri.path.slice(base.length),
      // As a document has it, so an edit's offsets are the document's.
      text: f.text.replace(/^\uFEFF/, ""),
    }))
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
  title: string,
  resolvers: ThemeFile[],
): Promise<ThemeFile | null | undefined> {
  if (resolvers.length <= 1) return resolvers[0] ?? null
  const picked = await vscode.window.showQuickPick(
    resolvers.map(resolver => ({ label: resolver.uri, resolver })),
    { title, placeHolder: "Themes from which resolver?" },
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

/** The tokens a command works on, with their themes worked out. */
interface Work {
  folder: vscode.Uri
  sets: ThemeSet[]
  unused: string[]
  /** The files the themes were read from, by path from `folder`. */
  files: Map<string, string>
  rootPx: number
}

/** The themes of the files `named`, or by `resolver`, or of every token file. */
async function workOn(
  folder: vscode.Uri,
  named: string[],
  resolver: ThemeFile | null,
): Promise<Work> {
  const sources = await sourcesIn(folder)
  const files = new Map([
    ...[...sources.tokens, ...sources.resolvers].map(
      f => [f.uri, f.text] as const,
    ),
    ...(resolver ? await filesOf(folder, resolver) : []),
  ])
  const rem =
    vscode.workspace
      .getConfiguration("tokenAtlas", folder)
      .get<number>("rootFontSize") ?? 16
  return {
    folder,
    files,
    rootPx: rem > 0 ? rem : 16,
    ...chooseSets(sources, named, path => files.get(path)),
  }
}

/**
 * Settle which tokens `job` works on, then run it. When they make no themes,
 * the message offers to choose the files.
 */
async function withThemes(
  title: string,
  job: (work: Work) => Promise<void>,
): Promise<void> {
  const folder = await pickFolder(`${title}: which folder?`)
  if (!folder) return
  const { tokens, resolvers } = await sourcesIn(folder)
  const resolver = await pickResolver(title, resolvers)
  if (resolver === undefined) return
  const run = async (named: string[]): Promise<void> => {
    try {
      await job(await workOn(folder, named, resolver))
    } catch (err) {
      if (!(err instanceof ThemeSetError)) throw err
      // Which files to use is the one thing a person can settle from here.
      const choose = !named.length && tokens.length > 1
      const answer = await vscode.window.showErrorMessage(
        err.message,
        ...(choose ? [CHOOSE] : []),
      )
      if (answer !== CHOOSE) return
      const picked = await vscode.window.showQuickPick(
        tokens.map(f => ({ label: f.uri })),
        {
          canPickMany: true,
          title,
          placeHolder: "Which files hold the tokens?",
        },
      )
      if (picked?.length) await run(picked.map(p => p.label))
    }
  }
  await run(resolver ? [resolver.uri] : [])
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
  for (const [name, type] of entries)
    if (name.endsWith(".tokens.json") && !(type & vscode.FileType.Directory)) {
      files.set(name, await readWhole(vscode.Uri.joinPath(target, name)))
    }
  return files
}

/** A file's text whatever its size: the cap is for a scan, and Figma's files can be over it. */
const readWhole = async (uri: vscode.Uri) =>
  Buffer.from(await vscode.workspace.fs.readFile(uri)).toString("utf8")

async function writeFiles(
  { folder, sets, unused, rootPx }: Work,
  report: vscode.OutputChannel,
): Promise<void> {
  const into =
    vscode.workspace
      .getConfiguration("tokenAtlas", folder)
      .get<string>("figmaFolder") || FIGMA_FOLDER
  const target = vscode.Uri.joinPath(folder, into)
  const result = figmaInto(
    figmaExport(sets, rootPx),
    into,
    await filesIn(target),
    unused,
  )
  for (const { name, text } of result.files)
    await vscode.workspace.fs.writeFile(
      vscode.Uri.joinPath(target, name),
      Buffer.from(text, "utf8"),
    )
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
}

/** Each `.json` file at `uri`: itself, or every one under it when it is a folder. */
async function exportedAt(uri: vscode.Uri): Promise<vscode.Uri[]> {
  const { type } = await vscode.workspace.fs.stat(uri)
  if (type !== vscode.FileType.Directory) return [uri]
  const entries = await vscode.workspace.fs.readDirectory(uri)
  const inside = await Promise.all(
    entries.map(([name, kind]) =>
      kind === vscode.FileType.Directory || name.endsWith(".json")
        ? exportedAt(vscode.Uri.joinPath(uri, name))
        : [],
    ),
  )
  return inside.flat()
}

async function bringBack(
  { folder, sets, files, rootPx }: Work,
  picked: vscode.Uri[],
  report: vscode.OutputChannel,
): Promise<void> {
  const exports: ThemeFile[] = []
  for (const file of (await Promise.all(picked.map(exportedAt))).flat()) {
    const uri = vscode.workspace.asRelativePath(file)
    try {
      exports.push({ uri, text: await readWhole(file) })
    } catch {
      throw new ThemeSetError(`${uri} cannot be read.`)
    }
  }
  if (!exports.length)
    throw new ThemeSetError("There is no .json file in that folder.")
  // One object for each file, so its tokens' edits are counted and made as one's.
  const own = new Map(
    [...files]
      .filter(([path]) => !isInstalled(`/${path}`))
      .map(([path, text]) => [
        path,
        { path, uri: vscode.Uri.joinPath(folder, path), text },
      ]),
  )
  const result = fromFigma(exports, sets, path => own.get(path), rootPx)
  report.replace(describeFigmaReturn(result, false))
  const out = new Set(result.skipped.map(s => s.token)).size
  const tell = async (text: string) => {
    const answer = await vscode.window.showInformationMessage(
      [
        text,
        ...(out ? [`Not brought back: ${out}, listed in the report.`] : []),
      ].join(" "),
      REPORT,
    )
    if (answer === REPORT) report.show()
  }
  if (!result.edits.size) return tell("No changes from Figma to write.")

  const accepted = await vscode.window.showQuickPick(
    [...result.edits].map(([token, edits]) => ({
      label: token,
      description: result.changes
        .filter(c => c.token === token)
        .map(c => c.change)
        .join(", "),
      detail: edits.map(e => e.file.path).join(", "),
      picked: true,
    })),
    {
      canPickMany: true,
      ignoreFocusOut: true,
      matchOnDescription: true,
      matchOnDetail: true,
      title: "Changes from Figma",
      placeHolder: "Untick a change to leave it out",
    },
  )
  if (!accepted?.length) return
  const edit = new vscode.WorkspaceEdit()
  const byFile = editsByFile(
    result,
    accepted.map(a => a.label),
  )
  for (const [{ uri }, edits] of byFile) {
    const document = await vscode.workspace.openTextDocument(uri)
    for (const { offset, length, content } of edits)
      edit.replace(
        uri,
        new vscode.Range(
          document.positionAt(offset),
          document.positionAt(offset + length),
        ),
        content,
      )
  }
  const count = (n: number, what: string) => `${n} ${what}${n === 1 ? "" : "s"}`
  if (await vscode.workspace.applyEdit(edit))
    await tell(
      `Changed ${count(accepted.length, "token")} in ${count(byFile.size, "file")}, as in Figma.`,
    )
}

export function registerFigma(context: vscode.ExtensionContext): void {
  const report = vscode.window.createOutputChannel("Token Atlas: Figma")
  context.subscriptions.push(
    report,
    vscode.commands.registerCommand("tokenAtlas.writeFigmaFiles", () =>
      withThemes("Write Files for Figma", work => writeFiles(work, report)),
    ),
    vscode.commands.registerCommand("tokenAtlas.readFigmaFiles", async () => {
      const title = "Bring Changes Back from Figma"
      const picked = await vscode.window.showOpenDialog({
        title,
        openLabel: "Compare",
        canSelectMany: true,
        canSelectFiles: true,
        canSelectFolders: true,
        filters: { "Figma variables": ["json"] },
      })
      if (picked)
        await withThemes(title, work => bringBack(work, picked, report))
    }),
  )
}
