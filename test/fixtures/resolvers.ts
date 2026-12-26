/**
 * A resolver document as the tests write one: a set of `base`, then a theme
 * modifier whose light and dark contexts each list a file, then `more`.
 */
export const themeResolver = (
  base = "base.json",
  more: Record<string, object> = {},
) => ({
  version: "2025.10",
  sets: { base: { sources: [{ $ref: base }] } },
  modifiers: {
    theme: {
      contexts: {
        light: [{ $ref: "light.json" }],
        dark: [{ $ref: "dark.json" }],
      },
    },
    ...more,
  },
  resolutionOrder: [
    { $ref: "#/sets/base" },
    ...["theme", ...Object.keys(more)].map(m => ({ $ref: `#/modifiers/${m}` })),
  ],
})
