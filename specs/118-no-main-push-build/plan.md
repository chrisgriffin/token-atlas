# Plan

Drop `push: branches: [main]` from the build workflows; add a test that reads their `on:` block.

## Surfaces touched

- `.github/workflows/`: live on merge to develop; the push trigger only fired on main.
