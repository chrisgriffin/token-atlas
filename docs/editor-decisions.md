# Visual editor decisions

Design choices already made for the visual editor (`src/webview/`). Keep them when you change it.

## The table

- **Rows never nest.** The Design Tokens view on the left does the navigating, so the table stays flat.
- **One section per group, as in Figma's variables table.** The heading shows the parent path dimmed and the group's own name in full, and sticks under the column header. A row shows only the token's own name.
- **A group's own tokens come before its subgroups.** Each group then has one heading, so the order can differ from the file's.
- **Group names keep their own case and can be edited.** They are never uppercased. Clicking a name in a heading opens the group's panel, where it is renamed.
- **The Name column stays in place while the table scrolls sideways.** It scrolls only when there are more mode columns than fit: each keeps at least 180px, room for a swatch and a reference, instead of shrinking until neither can be read. Headings stay in view in both directions. A table that fits, and any table with one value column, looks as it did.
- **A click anywhere in an editable cell starts the edit.** The text alone is too small a target.
- **The dropdown arrow in a value cell sits right after the content**, not at the cell's far edge.

## Changing several rows

- **Each row has a checkbox**, because a click in the row's cells starts an edit. Cmd or Ctrl-click and Shift-click pick a row from anywhere on it, and those never start one.
- **The picked rows and the current row are separate.** A plain click or an arrow key moves the current row and leaves the picked ones alone. Shift counts from the current row.
- **The checkbox shows on hover, on the current row, and on every row once one is picked.** It sits in space the row already had, so names keep their place under the group's heading.
- **The bar of actions sits under the table.** Above it, every row would move as the first one is picked.
- **The types are a menu, not a select.** An arrow key on a closed select picks the next option on Windows and Linux, which here would write it to every picked row.
- **An action covers only the picked rows on show.** The count leaves out a row the filter hides, so what the bar says is what changes.
- **An inherited token has no checkbox.** It has no key in the file to change.
- **The arrow keys carry on in the table** after a prompt, finished or canceled, and when the control with focus goes away, as with a deleted row or the bar, the panel or the alias picker closing. Changing the type asks nothing, so focus stays on its button.
- **After the current row is deleted, the arrow keys go on from its place**: down to the row that followed it, up to the one before. A new filter or group starts at the top.
- **Each action is one undo step**, and runs the same code as the action on one row.
- **No move to another group.** A row alone cannot make one either: it changes the token's path, so every reference and code use has to follow.

## Values and aliases

- **A color you can edit has a color picker**, wherever it appears: a table cell, the detail panel, or a color inside a shadow, border or gradient.
- **The alias picker shows a swatch and the token's path in monospace.** A token that is not a color gets its type's icon.
- **No Value and Alias tabs.** The detail panel has one Value section, which shows whichever the token holds.
- **Color channels show the numbers the file holds.** sRGB red, green and blue stay 0 to 1, not 0 to 255.

## The detail panel

**Its text and number fields write as you type**, once typing pauses, and closing the panel with Escape writes what is left. Escape discards only an unfinished rename, and raw JSON waits for its _Save value_.

The header is still open to a better design. Until it gets one:

- **Its actions look like buttons, never bare icons.** Without a button's shape they read as loose icons.
- **Close sits alone in the top right corner, outlined.** It acts on the panel, so it stays out of the token's actions.
- **No token action sits beside the breadcrumb**, which can grow long. The space under it keeps a short one clear of the buttons.
- **No color swatch tile in the header.** It does not suit every token type.
- **Focus in the panel stays in it.** When the control with focus goes away or is disabled, as after Unlink, Remove or Reload, focus goes to the control before it, so Tab goes on from there. A held Enter does not press that one. When the panel moves to another node, as from a breadcrumb, the panel itself takes it. Escape then closes the panel.
- **Enter in a value or description field writes it and stays there**, so Escape and Tab still work.

## Modes

- **The mode switch is a dropdown, never a segmented control.** There is no telling how many themes a file has.
- **Side by side, each mode gets a column**, and a cell that holds an alias still shows the alias.
- **Every mode's cells can be edited**, not only the open file's. An edit never changes the mode beneath it, but an edit to a lower mode changes every mode built on it too, as does an edit to a file another context or a set also lists. A mode with nowhere of its own to write is read-only.
- **A mode built from several files writes to its last one.** Editing `darkHighContrast` adds an override there and never changes the `dark` file under it.
- **The component tier has no modes.** A resolver gives mode columns only to a file that is the last whole file of one of its contexts. A file only a set lists gets none from it.
- **Tokens Studio `$themes` get no mode columns.** They are sets inside one file, not a file per mode.

## Resizing

- **A canceled drag goes back to the width it started from and saves nothing**, for columns and for the panel. The width shown is the width saved.

## Recorded elsewhere

- Editing a token a group inherits: [design.md § 4.3](./design.md#43-aliases--references).
- The setting behind one mode or side by side: `tokenAtlas.modeView` in the [README](../README.md#settings).
