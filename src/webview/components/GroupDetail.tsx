import type { GroupNode, TokenType, ValidationIssue } from "../../core/types"
import { countTokens } from "../../core/parse"
import { TextInput } from "../editors/fields"
import {
  DeprecatedField,
  DeprecatedPill,
  NodeHeader,
  Problems,
  Section,
  TypeSelect,
  useSent,
  type Waiting,
} from "./shared"

interface GroupDetailProps {
  group: GroupNode
  issues?: ValidationIssue[]
  /** Writes the description; returns the write's number. */
  onChangeDescription: (description: string) => number
  onRename: (newName: string) => void
  onDelete: () => void
  onMove: (direction: "up" | "down") => void
  onClose: () => void
  /** Opens a group from the header's breadcrumb. */
  onOpenPath?: (path: string[]) => void
  /** The last deprecation write `group` answers. */
  wrote: number
  /** How many edits of a value, description or type `group` answers. */
  edited?: number
  /** The writes still on their way to `group`. */
  waiting?: Waiting
  onChangeDeprecated: (deprecated: boolean | string | undefined) => number
  onChangeType: (type: TokenType | undefined, starterValue?: unknown) => void
}

/**
 * Right-panel editor for a group: description, type and deprecation, plus
 * rename, move and delete for an owned group only — a heading that only
 * `$extends` or a group-level `$ref` gives has no key of its own to edit.
 */
export function GroupDetail({
  group,
  issues,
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
}: GroupDetailProps) {
  const tokens = countTokens(group)
  const [description, sendDescription] = useSent(
    group,
    edited,
    waiting?.description,
  )
  const newType = waiting?.type.at(-1)
  const type = newType ? newType.to : group.type
  return (
    <div style={{ padding: "14px 20px 24px" }}>
      <NodeHeader
        name={group.name}
        path={group.path}
        badge={
          <>
            <DeprecatedPill value={group.deprecated} />
            <span className="pill" style={{ opacity: 0.7 }}>
              group
            </span>
          </>
        }
        below={
          <TypeSelect
            value={type}
            inherited={group.inheritedType}
            onChange={onChangeType}
          />
        }
        summary={`${tokens} ${tokens === 1 ? "token" : "tokens"}`}
        onOpenPath={onOpenPath}
        // A group only `$extends` or a group-level `$ref` gives has no key in
        // the file to edit.
        {...(!group.inheritedFrom && { onRename, onMove, onDelete })}
        onClose={onClose}
      />

      <Problems issues={issues} />

      {(type ?? group.inheritedType) && (
        <Section label="Contents">
          <span style={{ opacity: 0.8 }}>
            <code>$type {type ?? group.inheritedType}</code>
            {type
              ? " applies to every descendant without its own"
              : " inherited from an ancestor"}
          </span>
        </Section>
      )}

      <Section label="Description">
        <TextInput
          key={group.path.join(".")}
          value={description?.to ?? group.description ?? ""}
          placeholder="Optional $description"
          onCommit={text => sendDescription(text, onChangeDescription(text))}
        />
      </Section>

      <DeprecatedField
        node={group}
        wrote={wrote}
        waiting={waiting?.reason}
        onChange={onChangeDeprecated}
      />
    </div>
  )
}
