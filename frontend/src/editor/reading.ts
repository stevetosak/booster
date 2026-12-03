/**
 * The features of a language client in booster: the reading ones. A client
 * leaves out those where a server edits files or runs its commands, and the
 * file watch, which the editor's file system cannot keep: each server watches
 * its checkout itself.
 */

import type { DynamicFeature, StaticFeature } from "vscode-languageclient/browser";

/** The features a client leaves out, by their LSP method. */
export const leftOut: ReadonlySet<string> = new Set([
  "textDocument/rename",
  "textDocument/formatting",
  "textDocument/rangeFormatting",
  "textDocument/onTypeFormatting",
  "textDocument/codeAction",
  "textDocument/codeLens",
  "workspace/executeCommand",
  "textDocument/linkedEditingRange",
  "textDocument/documentColor",
  "workspace/didChangeWatchedFiles",
]);

export type Feature = StaticFeature | DynamicFeature<unknown>;

/** Whether a client keeps a feature. */
export function kept(feature: Feature): boolean {
  return !("registrationType" in feature && leftOut.has(feature.registrationType.method));
}
