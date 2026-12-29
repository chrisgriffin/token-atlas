/**
 * The typed contract between the extension host and the webview.
 *
 * Both sides import these types so the message channel stays honest. The
 * webview sends *intents* (it never writes files); the host sends *state*.
 */
import type {
  TokenDocumentModel,
  TokenNode,
  TokenType,
  ValidationResult,
} from "../core/types"
import type { ContrastTarget } from "../core/color"
import type { ModeCell } from "../core/modes"

/** Webview -> Host. */
export type WebviewToHost =
  | { type: "ready" }
  | { type: "setValue"; path: string[]; value: unknown }
  | { type: "setDescription"; path: string[]; description: string }
  | {
      type: "setDeprecated"
      path: string[]
      deprecated: boolean | string | undefined
      /** A replacement token to name in the reason (`""` takes it out); the host writes it. */
      replacement?: string
      /** Counts the panel's writes from 1, for `State.wrote`. */
      write?: number
    }
  | ({ type: "setType" } & TypeChange)
  /** The three bulk edits (#177), each one undo step. */
  | { type: "setTypes"; changes: TypeChange[] }
  | { type: "deprecateNodes"; paths: string[][] }
  | { type: "deleteNodes"; paths: string[][] }
  | { type: "addToken"; parentPath: string[]; name: string }
  | { type: "addGroup"; parentPath: string[]; name: string }
  | { type: "deleteNode"; path: string[] }
  | { type: "renameNode"; path: string[]; newName: string }
  | { type: "moveNode"; path: string[]; direction: "up" | "down" }
  /** Full new order of the non-$ keys under `parentPath` (drag and drop). */
  | { type: "reorderNodes"; parentPath: string[]; order: string[] }
  | { type: "openAsText" }
  /** The table's scope changed in the webview (chip cleared). */
  | { type: "setScope"; path: string[] }
  /** Column widths after a resize, saved for every token file. */
  | { type: "setColumnWidths"; widths: ColumnWidths }
  /** Make this context of the file's modifier the active resolution. */
  | { type: "setMode"; context: string }
  /** Write the value `path` has in `context`: `$value` in the context's own
   *  file, or the token's entry for a mode written inside it. */
  | { type: "setModeValue"; context: string; path: string[]; value: unknown }
  /** The toolbar's view toggle; saved as `tokenAtlas.modeView`. */
  | { type: "setModeView"; view: ModeView }
  /** Open a Referenced by entry in another file (#83). */
  | { type: "openReference"; reference: TokenReference }

/** A new `$type` for one node; `undefined` takes its own out. */
export interface TypeChange {
  path: string[]
  tokenType: TokenType | undefined
  /** Written as `$value` with the type, in the same undo step. */
  starterValue?: unknown
}

/** One place Find All References found a token used (#83). */
export interface TokenReference {
  /** The file it is in. */
  uri: string
  /** That file, relative to the workspace, as the panel shows it. */
  file: string
  /** 1-based line, and the 0-based column the cursor goes to. */
  line: number
  character: number
  /** In a token file, the token whose `$value` uses it; unset in code. */
  path?: string[]
  /** That token's resolved value and type, from its own file. */
  value?: unknown
  type?: TokenType
}

export type ModeView = "single" | "sideBySide"

/**
 * The modes of a file a resolver modifier lists as one (`core/modes.ts`), or
 * those its own tokens write (`core/inlineModes.ts`, `inline`).
 */
export interface Modes {
  /** The modes are inside the tokens: `own` is their `$value`, and which one
   *  shows is the editor's own state, not an active resolution. */
  inline?: boolean
  modifier: string
  /** Every context, in the resolver's order. */
  contexts: string[]
  /** The context this file is the last file of: its cells are the file's own. */
  own: string
  /** The context the active resolution has chosen, or `own` when it names none. */
  active: string
  /** Context → dotted token path → cell. */
  values: Record<string, Record<string, ModeCell>>
}

/** Token-table column widths in px; a missing column keeps its default. */
export type ColumnWidths = Partial<Record<"name" | "value" | "type", number>>

/** Settings the visual editor needs. Mirrors `contributes.configuration`. */
export interface EditorSettings {
  /** `px` per `rem`, for dimension conversions. */
  rootFontSize: number
  /** Colour space new colour tokens are created in. */
  defaultColorSpace: string
  /** Unit new dimension tokens are created in. */
  defaultDimensionUnit: "px" | "rem"
  /** WCAG level the colour preview judges contrast against. */
  contrastTarget: ContrastTarget
  /** One mode at a time, or every mode side by side. */
  modeView: ModeView
  /** Whether the table offers to deprecate; unset is off. */
  deprecationWorkflow?: boolean
}

interface State {
  /** The document's URI: the right-click menu's commands act on it. */
  uri: string
  model: TokenDocumentModel
  validation: ValidationResult
  /** Tokens defined in other files (for cross-file alias references). */
  externalTokens: TokenNode[]
  /** The last `setDeprecated` write done with, landed or not, when the file
   *  was read for this; 0 for none. */
  wrote: number
  /** How many `setValue`, `setModeValue`, `setDescription`, `setType` and
   *  `setTypes` edits were done with then, landed or not, since `ready`. They
   *  come in order, so a count will do. */
  edited: number
  settings: EditorSettings
  /** Group the table is scoped to, chosen in the Tokens panel. */
  scope: string[]
  /** Token the panel asked to open, delivered once on `init`. */
  selected?: string[]
  /** Saved table column widths, shared by every token file. */
  columnWidths: ColumnWidths
  /** Set when this file is a mode of a resolver modifier, or its tokens write modes. */
  modes?: Modes
}

/** Host -> Webview. */
export type HostToWebview =
  | ({ type: "init" } & State)
  | ({ type: "update" } & State)
  | { type: "error"; message: string }
  /** The Tokens panel selected a group; scope the table to it, and open the
   *  detail panel on `select` when it picked a token rather than a group. */
  | { type: "scope"; path: string[]; select?: string[] }
  /** A rename landed: a detail panel on `path` (or inside it) follows it. */
  | { type: "renamed"; path: string[]; newName: string }
  /** A delete landed: a detail panel on `path` (or inside it) closes. */
  | { type: "deleted"; path: string[] }
  /** Find All References on `path`: open its detail panel and list them. */
  | { type: "references"; path: string[]; references: TokenReference[] }
