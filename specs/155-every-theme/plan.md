# Plan: Every theme's value shows at once, in the hover and as table columns

## Design

`src/core/themes.ts` (new, pure) turns a token into theme groups, `{ title, rows: { name, value, resolved }[] }`: one function for inline modes, and the rule that drops a group whose rows agree. `core/modes.ts` splits `contextValues` so a context's merged tokens can be kept and read for one path at a time.

`src/core/hover.ts` draws the groups it is given. `src/host/themes.ts` (new) collects them for `buildTokenHover`: resolver contexts are merged once per workspace index and kept beside it, so a hover after the first is a lookup.

The table already draws a column per mode from `Modes`. `inlineModes.ts` fills the same shape from the document itself, `Modes` gains `inline`, and `ModeCell` gains `fallback`. `setModeValue` writes the mode's entry in this document when the modes are inline. The first edit to an inherited token copies its modes with its `$value`, since a local token replaces the inherited one whole.

## Edge cases

- A mode that leads to a missing token shows as unresolved in its row, and the rest of the table stands.
- A path held by one context only: the other context's row is absent from the token's list, not blank.
- A resolver modifier that does not touch the token: its rows agree, so there is no table.
- A `$`-prefixed key under `mode` is not a mode.
- A composite value per theme: its parts on lines of their own, as the card's own value shows them.
- One resolver with more contexts than a card can hold: every row is listed and the card scrolls.

## Surfaces touched

- `src/core/`: `themes.ts`, `modes.ts`, `inlineModes.ts`, `hover.ts`, `index.ts`.
- `src/host/`: `themes.ts`, `languageFeatures.ts`, `exportFeatures.ts`, `tokenEditorProvider.ts`, `workspaceIndex.ts`.
- `src/webview/`: `App.tsx`, `components/Table.tsx`, `styles`; `src/shared/protocol.ts`.
- `package.json` (`tokenAtlas.modeView` default and description), `README.md`, `docs/design.md`, `docs/architecture.md`.
