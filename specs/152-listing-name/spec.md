# Spec: The extension is listed as Token Atlas: Design Tokens

**Issue**: [#152](https://github.com/chrisgriffin/token-atlas/issues/152)

## Overview

A Marketplace search weighs the display name most, and "Token Atlas" does not say what the extension is for. The listing's name, description and README title say "design tokens" in the same words.

## Functional requirements

- FR-001: `displayName` is "Token Atlas: Design Tokens"; `publisher` and `name` do not change, so installs and links keep working.
- FR-002: the manifest description opens on design tokens and names what the extension does with them.
- FR-003: the README's title is the display name, and its install line names it.
- FR-004: the command category, the settings section and the editor's own name stay "Token Atlas" and "Token Editor".

## Success criteria

- [x] The extension's display name is "Token Atlas: Design Tokens"; its id stays `chrisgriffinio.token-atlas`.
- [x] The manifest's description and the README's title and first lines name design tokens and what the extension does with them.
- [x] Docs that tell a person which name to look for use the new one.
- [x] **Runnable:** `test "$(jq -r .displayName package.json)" = "Token Atlas: Design Tokens"` exits 0.
