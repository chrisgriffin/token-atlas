/** Public surface of the Token Atlas core. Pure TS — no vscode, no DOM. */
export * from "./types"
export {
  parseTokens,
  countTokens,
  isReference,
  nodePath,
  referenceTarget,
  tokenReferenceAtOffset,
} from "./parse"
export {
  inlineModeValues,
  inlineModes,
  modeLookup,
  modeNames,
  referencesOf,
  tokenValues,
} from "./inlineModes"
export { expandExtends } from "./extends"
export { createParseCache } from "./parseCache"
export { tokenFileName } from "./fileName"
export { readThemes, type TokenTheme } from "./tokensStudio"
export {
  looksLikeResolver,
  inputIssues,
  parseResolver,
  resolutions,
  inlineSources,
  pointerTarget,
  resolutionCount,
  resolutionSources,
  type Fragment,
  type Resolver,
  type ResolverModifier,
} from "./resolver"
export {
  modeOf,
  modifierFiles,
  contextTokens,
  contextValues,
  resolverFiles,
} from "./modes"
export {
  chooseSets,
  fileSets,
  isFigmaFile,
  pathFrom,
  resolverSets,
  ThemeSetError,
  type ThemeFile,
  type ThemeSet,
} from "./themeSets"
export {
  describeFigmaExport,
  FIGMA_FOLDER,
  figmaExport,
  figmaInto,
  figmaSummary,
  type FigmaExport,
} from "./figma"
export { describeFigmaReturn, editsByFile, fromFigma } from "./fromFigma"
export { modeGroup, themeGroup, type ThemeGroup } from "./themes"
export {
  resolveAliases,
  scopedLookup,
  resolveValue,
  indexTokens,
  collectReferences,
  type Lookup,
} from "./resolve"
export {
  canNameToken,
  cssVarUsages,
  EXPORT_IDENTIFIER,
  exportCompletionContext,
  exportName,
  findTokenForIdentifier,
  isGeneratedCode,
  learnPrefix,
  memberCompletions,
  retargetIdentifier,
  scanIdentifiers,
  tokenMatcher,
  tokenUsages,
  type IdentifierOccurrence,
} from "./exportNames"
export { languageAt } from "./embedded"
export { findPathCollisions } from "./collisions"
export {
  buildTokenIndex,
  settledTokens,
  definitionsOf,
  type TokenIndexEntry,
} from "./tokenIndex"
export {
  classify,
  CODE_GLOB,
  DEFAULT_EXCLUDE,
  DEFAULT_GLOBS,
  hasTokenExtension,
  isInstalled,
  looksLikeTokens,
  MAX_SCAN_BYTES,
  packageEntry,
} from "./discovery"
export {
  findLiterals,
  indexTokenValues,
  matchingTokens,
  replacementFor,
  shippedTokens,
  sigilFor,
  type TokenValueIndex,
} from "./hardcoded"
export {
  validate,
  deprecation,
  deprecationMessage,
  deprecatedReferences,
  tokenReferences,
  deprecationReplacement,
  replacementKey,
  type DeprecatedReference,
} from "./validate"
export {
  lintTokens,
  parseLintConfig,
  type LintConfig,
  type LintConfigIssue,
} from "./lint"
export {
  aliasCandidates,
  aliasCompletionContext,
  describeValue,
  expectedTypeAt,
  type AliasContext,
} from "./aliases"
export { fuzzyMatches } from "./symbols"
export {
  upgradeLegacyValue,
  computeLegacyFixes,
  type LegacyFix,
} from "./legacy"
export {
  computeSetEdits,
  computeModeEdits,
  setTokenProperty,
  computeAddEdits,
  computeDeleteEdits,
  computeRenameEdits,
  computeReferenceRenameEdits,
  computeAliasRenameEdits,
  computeReplacementRenameEdits,
  computeRemoveAliasEdits,
  computeSwapEdits,
  computeReorderEdits,
  computeDeprecateEdits,
  computeRetargetEdits,
  deprecatedValue,
  RefusedEditError,
  type Edit,
} from "./serialize"
export {
  codeRenameEdits,
  keysAt,
  renameEdits,
  type RenameFile,
  PackageTokenError,
  type RenameTarget,
} from "./rename"
export { hoverMarkdown } from "./hover"
export { inlayValue } from "./inlay"
