/**
 * Find in files: the search the window keeps, where a hit opens, and what
 * the popup says of the hits. No DOM, no React.
 */

import type { Spot } from "./codeRoom";
import type { FindQuery, Found, Hit } from "./core";
import type { Marks } from "./match";

/** The last search, kept while the window runs so that Ctrl+Shift+F shows it again. */
export interface FindState {
  query: FindQuery;
  /** The checkout of the hits. */
  dir: string;
  found: Found | null;
  /** The selected hit. */
  at: number;
}

export const noFind: FindState = { query: { text: "", case: false, word: false, regex: false, mask: "" }, dir: "", found: null, at: 0 };

export type FindOption = "case" | "word" | "regex";

/** The option that Alt and a key turn on or off, by the key's code, as in JetBrains' Find in Files. */
export const optionKeys: Record<string, FindOption> = { KeyC: "case", KeyW: "word", KeyX: "regex" };

/** Where a hit opens: its line, with its first match selected. */
export function spotOf(hit: Hit): Spot {
  const first = hit.columns[0];
  return first ? { line: hit.line, column: first[0], end: first[1] } : { line: hit.line, column: 0 };
}

/** A hit's line as the list shows it: without its indent, the marks moved with the text. */
export function shownLine(hit: Hit): { text: string; marks: Marks } {
  const indent = hit.text.length - hit.text.trimStart().length;
  return {
    text: hit.text.slice(indent),
    marks: hit.ranges.map(([start, end]) => ({ start: Math.max(0, start - indent), end: Math.max(0, end - indent) })),
  };
}

/** The hit to select in new hits: the one selected before, where it still is, else the first. */
export function reselect(before: Hit | undefined, hits: readonly Hit[]): number {
  if (!before) return 0;
  return Math.max(0, hits.findIndex((h) => h.path === before.path && h.line === before.line));
}

/** "12 matches in 4 files", and that more are left out. */
export function summaryOf(found: Found): string {
  const text = counted(found.hits, "match", "matches");
  return found.more ? `${text}; more lines are left out` : text;
}

/** "3 usages in 2 files". */
export function usagesSummary(hits: readonly Hit[]): string {
  return counted(hits, "usage", "usages");
}

/** The hits' matches and files, counted: a line with no columns is one match. */
function counted(hits: readonly Hit[], one: string, many: string): string {
  const files = new Set(hits.map((h) => h.path)).size;
  const matches = hits.reduce((n, h) => n + Math.max(1, h.columns.length), 0);
  return `${matches} ${matches === 1 ? one : many} in ${files} ${files === 1 ? "file" : "files"}`;
}
