import { Close, Trash } from "../icons"
import type { TokenNode, TokenType } from "../../core/types"
import { deprecation } from "../../core/validate"
import { TypeOptions } from "./shared"

/** The value of the option that takes `$type` out; "" is the prompt's. */
const UNTYPED = "untyped"

/** What can be done to the picked rows (spec 177). It sits under the table,
 *  so no row moves when it comes and goes. */
export function SelectionBar({
  tokens,
  onChangeType,
  onDeprecate,
  onDelete,
  onClear,
}: {
  /** The picked rows on show. */
  tokens: TokenNode[]
  onChangeType: (type: TokenType | undefined) => void
  /** Unset while the deprecation workflow is off. */
  onDeprecate?: (tokens: TokenNode[]) => void
  onDelete: () => void
  onClear: () => void
}) {
  // One already deprecated keeps the reason it has.
  const current = tokens.filter(t => deprecation(t) === undefined)
  return (
    <div className="selection-bar" role="toolbar" aria-label="Selected tokens">
      <span className="selection-count">{tokens.length} selected</span>
      <select
        aria-label="Change type"
        value=""
        onChange={e =>
          onChangeType(
            e.target.value === UNTYPED
              ? undefined
              : (e.target.value as TokenType),
          )
        }
      >
        <option value="" disabled hidden>
          Change type…
        </option>
        <option value={UNTYPED}>untyped</option>
        <TypeOptions />
      </select>
      {onDeprecate && (
        <button
          className="secondary"
          disabled={!current.length}
          title={current.length ? undefined : "Already deprecated"}
          onClick={() => onDeprecate(current)}
        >
          Deprecate…
        </button>
      )}
      <button className="secondary" onClick={onDelete}>
        <Trash />
        Delete…
      </button>
      <button
        className="ghost"
        title="Clear selection (Esc)"
        aria-label="Clear selection"
        onClick={onClear}
      >
        <Close />
      </button>
    </div>
  )
}
