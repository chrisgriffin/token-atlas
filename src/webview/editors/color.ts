/**
 * Color helpers for the webview editors. The implementation lives in the pure
 * core (src/core/color.ts) so the host's DocumentColorProvider shares it; this
 * file re-exports the webview-facing surface and adds what a hex box shows.
 */
import {
  buildFromHex,
  fromCssColor,
  isDtcgColor,
  toHex,
  type DtcgColor,
} from "../../core/color"
import { obj } from "../lib/css"
import { settings } from "../lib/settings"
import { isRef } from "./fields"

export {
  COLOR_SPACES,
  CHANNEL_LABELS,
  toColor,
  buildFromColor,
  buildFromComponents,
  type DtcgColor,
} from "../../core/color"

/** What a hex box shows for a color value, black when no hex can. */
export const hexText = (value: unknown): string => toHex(value) ?? "#000000"

/** Whether that black only stands in, for a color no hex can show. One with a
 *  channel that is a reference has a hex, though the box cannot tell it. */
export const hexStandsIn = (value: unknown): boolean =>
  toHex(value) === null &&
  !(isDtcgColor(value) && (value.components as unknown[]).some(isRef))

/** `value` with an alpha the panel can show: a reference counts as the number it
 *  has in `resolved`, and any other alpha that is no number is dropped. */
export function withReadAlpha<T>(value: T, resolved: unknown): T {
  if (!isDtcgColor(value)) return value
  const alpha = isRef(value.alpha) ? obj(resolved).alpha : value.alpha
  return { ...value, alpha: typeof alpha === "number" ? alpha : undefined }
}

/** `value` as a color object: color text, such as a legacy hex, in its own
 *  space. Null for a value that is no color. */
export const colorOf = (value: unknown): DtcgColor | null =>
  isDtcgColor(value)
    ? value
    : typeof value === "string"
      ? fromCssColor(value)
      : null

/** What an edit keeps of `value`: a color's own space and alpha. A value that
 *  is no color has neither, so the edit makes a new one, in `newSpace`. */
export const keptOf = (
  value: unknown,
  newSpace = settings().defaultColorSpace,
): Pick<DtcgColor, "colorSpace" | "alpha"> =>
  colorOf(value) ?? { colorSpace: newSpace }

/** Whether color text that is not a hex, such as `rgb(0 0 0 / 0.5)`, has a
 *  part after its three channels: its alpha. */
const hasAlphaPart = (text: string) =>
  text
    .replace(/^color\(\s*\S+|^[a-z]+\(|\)$/g, "")
    .split(/[\s,/]+/)
    .filter(Boolean).length > 3

/**
 * The color typed in a hex box that shows `shown` for a color with `alpha`, or
 * null when the text is no color. Alpha that is typed is written, `ff` always
 * as opaque. Without it, or with the other digits shown, the alpha stays
 * exact: the hex rounds it. One that is no number is dropped. A short hex
 * writes none, as `#ff00` is also a pause on the way to `#ff0000`.
 */
export function fromHexBox(
  typed: string,
  shown: string,
  colorSpace: string,
  alpha: number | undefined,
): DtcgColor | null {
  const text = typed.trim().toLowerCase()
  const built = buildFromHex(text, colorSpace)
  if (!built) return null
  const { alpha: written = 1, hex, ...rest } = built
  const writes = text.startsWith("#")
    ? text.length === 9 && (written === 1 || text.slice(7) !== shown.slice(7))
    : written !== 1 || hasAlphaPart(text)
  const kept = typeof alpha === "number" ? alpha : undefined
  const next = writes ? (written === 1 ? undefined : written) : kept
  return { ...rest, ...(next !== undefined && { alpha: next }), hex }
}
