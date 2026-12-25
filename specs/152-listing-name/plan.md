# Plan: The extension is listed as Token Atlas: Design Tokens

## Design

Text only: `displayName` and `description` in `package.json`, the README's title, first paragraph and install line, and the Marketplace steps in `docs/releasing.md`. `test/ci/marketplace-listing.test.ts` pins the name to the README's title and the id to what is installed today.

## Edge cases

- _Reopen Editor With…_ builds its entry from both names and reads "Token Editor - Token Atlas: Design Tokens"; `manifest-couplings.test.ts` pins it.

## Surfaces touched

- `package.json`, `README.md`, `docs/releasing.md`, `test/ci/`. No code, setting or command changes.
