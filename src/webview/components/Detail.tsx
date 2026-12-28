import { useMemo, useState } from "react"
import type { TokenNode, TokenType, ValidationIssue } from "../../core/types"
import { aliasTarget } from "../../core/parse"
import type { TokenReference } from "../../shared/protocol"
import { getEditor } from "../editors/registry"
import { summarize } from "../lib/css"
import { AliasPicker } from "./AliasPicker"
import { isRef, TextInput } from "../editors/fields"
import { Glyph } from "./Glyph"
import { Link, Unlink } from "../icons"
import { Preview } from "./Preview"
import {
  DeprecatedField,
  DeprecatedPill,
  InheritedPill,
  NodeHeader,
  Problems,
  Section,
  TypeSelect,
  useSent,
  type Waiting,
} from "./shared"
import { starterFor } from "../lib/defaults"

interface DetailProps {
  token: TokenNode
  allTokens: TokenNode[]
  externalTokens: TokenNode[]
  issues?: ValidationIssue[]
  /** Both write, and return the write's number. */
  onChangeValue: (value: unknown) => number
  onChangeDescription: (description: string) => number
  onRename: (newName: string) => void
  onDelete: () => void
  onMove: (direction: "up" | "down") => void
  onClose: () => void
  /** Opens a group from the header's breadcrumb. */
  onOpenPath?: (path: string[]) => void
  /** The last deprecation write `token` answers. */
  wrote: number
  /** How many edits of a value, description or type `token` answers. */
  edited?: number
  /** The writes still on their way to `token`. */
  waiting?: Waiting
  onChangeDeprecated: (
    deprecated: boolean | string | undefined,
    replacement?: string,
  ) => number
  onChangeType: (type: TokenType | undefined, starterValue?: unknown) => void
  /** Find All References' answer for this token, when it was asked (#83). */
  references?: TokenReference[]
  onOpenReference?: (reference: TokenReference) => void
}

export function Detail({
  token,
  allTokens,
  externalTokens,
  issues,
  onChangeValue,
  onChangeDescription,
  onRename,
  onDelete,
  onMove,
  onClose,
  onOpenPath,
  wrote,
  edited,
  waiting,
  onChangeDeprecated,
  onChangeType,
  references,
  onOpenReference,
}: DetailProps) {
  // The token is a value or a reference, never both — so there is one Value
  // section showing whichever it is, and a link button that swaps between them.
  // `picking` is the token list, open while choosing a target.
  const [picking, setPicking] = useState(false)
  // Two edits can be sent before the host answers the first (a field's blur
  // commit, then the click that caused it), so the editors build on the value
  // last sent until the host is done with it.
  const [sent, send] = useSent(token, edited, waiting?.value)
  const value = sent ? sent.to : token.value
  const changeValue = (next: unknown) => send(next, onChangeValue(next))
  // What a reference on its way resolves to comes with the update.
  const reference = sent ? aliasTarget(sent.to) : token.reference
  const isAlias = sent ? reference !== undefined : token.isAlias
  // Taken off, a type leaves the one a group gives, which comes with the update.
  const newType = waiting?.type.at(-1)
  const ownType = newType
    ? newType.to
    : token.typeIsInherited
      ? undefined
      : token.type
  const type = newType?.to ?? token.type
  // The token once every edit lands, a reference just picked included.
  const newValue = waiting?.value.at(-1)
  const latest = {
    ...token,
    ...(newType && { type: newType.to }),
    ...(newValue && { value: newValue.to, isAlias: isRef(newValue.to) }),
  }
  const [description, sendDescription] = useSent(
    token,
    edited,
    waiting?.description,
  )
  const referenceCandidates = useMemo(
    () => [...allTokens, ...externalTokens],
    [allTokens, externalTokens],
  )

  // A replacement of the same type, never the token itself.
  const replacements = useMemo(() => {
    const type = token.resolvedType ?? token.type
    const self = token.path.join(".")
    const keys = referenceCandidates
      .filter(t => !type || (t.resolvedType ?? t.type) === type)
      .map(t => t.path.join("."))
      .filter(k => k !== self)
    return [...new Set(keys)].sort()
  }, [referenceCandidates, token])

  const TypeEditor = isAlias ? undefined : getEditor(type)
  const resolvedType = token.resolvedType ?? token.type
  const resolvedText =
    token.resolvedValue === undefined
      ? ""
      : summarize(token.resolvedValue, resolvedType)
  // An alias with no $type of its own (none declared, none from a group)
  // takes the referenced token's type.
  const typeViaReference =
    !token.type && token.isAlias ? token.resolvedType : undefined

  const unresolved = token.resolvedValue === undefined
  const linkButton = isAlias ? (
    <button
      className="ghost"
      disabled={unresolved || !!sent}
      title={
        unresolved
          ? "Unresolved: there is no value to unlink to"
          : "Use the value it resolves to instead of the reference"
      }
      aria-label="Unlink from token"
      onClick={() => {
        // Materialize the alias into a concrete value.
        onChangeValue(token.resolvedValue)
        setPicking(false)
      }}
    >
      <Unlink />
    </button>
  ) : (
    <button
      className="ghost"
      title="Reference another token instead of this value"
      aria-label="Link to token"
      onClick={() => setPicking(p => !p)}
    >
      <Link />
    </button>
  )

  const aliasPicker = (
    <div style={{ marginTop: 8 }}>
      <AliasPicker
        tokens={referenceCandidates}
        currentPath={token.path}
        currentType={type}
        selectedRef={reference}
        autoFocus
        onPick={reference => {
          onChangeValue(`{${reference}}`)
          setPicking(false)
        }}
      />
    </div>
  )

  return (
    <div style={{ padding: "14px 20px 24px" }}>
      <NodeHeader
        name={token.name}
        path={token.path}
        badge={
          <>
            <InheritedPill from={token.inheritedFrom} />
            <DeprecatedPill value={token.deprecated} />
          </>
        }
        below={
          <TypeSelect
            value={ownType}
            inherited={token.typeIsInherited ? token.type : typeViaReference}
            from={typeViaReference ? "reference" : "group"}
            onChange={next => onChangeType(next, starterFor(latest, next))}
          />
        }
        summary={resolvedText && <span className="mono">{resolvedText}</span>}
        onOpenPath={onOpenPath}
        // An inherited token has no key in the file to edit.
        {...(!token.inheritedFrom && { onRename, onMove, onDelete })}
        onClose={onClose}
      />

      <Problems issues={issues} />

      <Preview token={token} />

      <Section label="Value" aside={linkButton}>
        {isAlias ? (
          <>
            <div className="ref-row">
              <button
                className="ref-chip"
                title="Pick a different token"
                onClick={() => setPicking(p => !p)}
              >
                <code>{reference}</code>
              </button>
              {sent ? null : token.resolvedValue !== undefined ? (
                <span className="resolved mono" title={resolvedText}>
                  <span className="arrow">→</span>
                  <Glyph value={token.resolvedValue} type={resolvedType} />
                  {resolvedText}
                </span>
              ) : (
                <span className="sev-error" style={{ fontSize: "0.9em" }}>
                  unresolved
                </span>
              )}
            </div>
            {picking && aliasPicker}
          </>
        ) : (
          <>
            {TypeEditor ? (
              <>
                <TypeEditor
                  value={value}
                  resolved={
                    sent
                      ? resolvedFor(value, token.value, token.resolvedValue)
                      : token.resolvedValue
                  }
                  onChange={changeValue}
                />
                <AdvancedJson value={value} onChange={changeValue} />
              </>
            ) : (
              <RawJsonEditor value={value} onChange={changeValue} />
            )}
            {picking && aliasPicker}
          </>
        )}
      </Section>

      {references && (
        <ReferencedBy
          token={token}
          references={references}
          onOpen={reference => onOpenReference?.(reference)}
        />
      )}

      <Section label="Description">
        <TextInput
          key={token.path.join(".")}
          value={description?.to ?? token.description ?? ""}
          placeholder="Optional $description"
          onCommit={text => sendDescription(text, onChangeDescription(text))}
        />
      </Section>

      <DeprecatedField
        node={token}
        wrote={wrote}
        waiting={waiting?.reason}
        onChange={onChangeDeprecated}
        replacements={replacements}
      />
    </div>
  )
}

/** What each reference in `value`, still on its way, resolves to: as in the
 *  file, where `was` and `resolved` are from, or not known where it is new. */
function resolvedFor(value: unknown, was: unknown, resolved: unknown): unknown {
  if (isRef(value)) return pretty(value) === pretty(was) ? resolved : undefined
  if (!value || typeof value !== "object") return value
  const part = (v: unknown, key: string) =>
    (v as Record<string, unknown> | undefined)?.[key]
  const parts = Object.entries(value).map(([key, v]) => [
    key,
    resolvedFor(v, part(was, key), part(resolved, key)),
  ])
  return Array.isArray(value)
    ? parts.map(([, v]) => v)
    : Object.fromEntries(parts)
}

const pretty = (v: unknown) => JSON.stringify(v, null, 2)

/** True when `text` parses to JSON that prints as `json`. */
const sameJson = (text: string, json: string) => {
  try {
    return pretty(JSON.parse(text)) === json
  } catch {
    return false
  }
}

/** Raw JSON editor used for any type without a dedicated editor. Untouched,
 *  it follows the value; edited, a change to the value underneath it is
 *  flagged and Save refused until the box is reloaded, so a save never puts
 *  back a value older than the current one. */
function RawJsonEditor({
  value,
  onChange,
}: {
  value: unknown
  onChange: (v: unknown) => void
}) {
  const current = pretty(value)
  // `base` is the value the text was last loaded from.
  const [base, setBase] = useState(current)
  const [text, setText] = useState(current)
  const [error, setError] = useState<string | null>(null)
  if (current !== base && (text === base || sameJson(text, current))) {
    setBase(current)
    setText(current)
  }
  const stale = current !== base
  return (
    <div>
      <textarea
        value={text}
        rows={Math.min(12, Math.max(3, text.split("\n").length))}
        spellCheck={false}
        onChange={e => setText(e.target.value)}
      />
      {stale && (
        <div
          style={{
            marginTop: 6,
            display: "flex",
            alignItems: "center",
            gap: 10,
          }}
        >
          <span style={{ color: "var(--vscode-editorWarning-foreground)" }}>
            The value changed since you started editing.
          </span>
          <button
            className="secondary"
            onClick={() => {
              setBase(current)
              setText(current)
              setError(null)
            }}
          >
            Reload
          </button>
        </div>
      )}
      <div
        style={{ marginTop: 6, display: "flex", alignItems: "center", gap: 10 }}
      >
        <button
          disabled={stale}
          onClick={() => {
            try {
              const parsed = JSON.parse(text)
              setError(null)
              onChange(parsed)
            } catch {
              setError("Not valid JSON — fix before saving.")
            }
          }}
        >
          Save value
        </button>
        {error && (
          <span style={{ color: "var(--vscode-errorForeground)" }}>
            {error}
          </span>
        )}
      </div>
    </div>
  )
}

/** Collapsible raw-JSON escape hatch shown beneath a dedicated editor. */
function AdvancedJson({
  value,
  onChange,
}: {
  value: unknown
  onChange: (v: unknown) => void
}) {
  return (
    <details style={{ marginTop: 12 }}>
      <summary style={{ cursor: "pointer", opacity: 0.7, fontSize: "0.85em" }}>
        Edit as JSON
      </summary>
      <div style={{ marginTop: 8 }}>
        <RawJsonEditor value={value} onChange={onChange} />
      </div>
    </details>
  )
}

/**
 * Find All References in the panel (#83): the tokens whose values use
 * this one, each with its value, then its uses in code by file and line.
 */
function ReferencedBy({
  token,
  references,
  onOpen,
}: {
  token: TokenNode
  references: TokenReference[]
  onOpen: (reference: TokenReference) => void
}) {
  const inTokens = references.filter(r => r.path)
  const inCode = references.filter(r => !r.path)
  return (
    <Section label="Referenced by">
      <div className="references">
        {references.length === 0 && (
          <p className="none">
            Nothing references {`{${token.path.join(".")}}`}.
          </p>
        )}
        {inTokens.length > 0 && <div className="eyebrow">Tokens</div>}
        {inTokens.map(r => {
          const name = r.path!.join(".")
          return (
            <button
              type="button"
              key={`${r.uri} ${name}`}
              className="row reference token"
              title={`Open ${name}`}
              onClick={() => onOpen(r)}
            >
              {/* The host resolved it in the token's own file: a path
                  alone could name a same-path token in another one. */}
              {r.value !== undefined && <Glyph value={r.value} type={r.type} />}
              <code>{name}</code>
              <span className="file">{r.file}</span>
            </button>
          )
        })}
        {inCode.length > 0 && <div className="eyebrow">Code</div>}
        {inCode.map(r => (
          <button
            type="button"
            key={`${r.uri}:${r.line}:${r.character}`}
            className="row reference code"
            title={`Open ${r.file}:${r.line}`}
            onClick={() => onOpen(r)}
          >
            <code>{`${r.file}:${r.line}`}</code>
          </button>
        ))}
      </div>
    </Section>
  )
}
