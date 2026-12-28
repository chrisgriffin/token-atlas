/**
 * Color helpers for the webview editors. The implementation lives in the pure
 * core (src/core/color.ts) so the host's DocumentColorProvider shares it; this
 * file re-exports the webview-facing surface and adds what a hex box shows.
 */
import { toHex } from "../../core/color"

export {
  COLOR_SPACES,
  CHANNEL_LABELS,
  isDtcgColor,
  toColor,
  buildFromColor,
  buildFromHex,
  buildFromComponents,
  type DtcgColor,
} from "../../core/color"

/** What a hex box shows for a color value, black when no hex can. */
export const hexText = (value: unknown): string => toHex(value) ?? "#000000"
