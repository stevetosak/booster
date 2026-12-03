/** Where a definition leads, in the code room's terms. */

import type { Spot } from "../codeRoom";

/** The checkout of dirs that holds a file, by the file's absolute path: the deepest one; null for none. */
export function checkoutOf(dirs: Iterable<string>, path: string): string | null {
  let best: string | null = null;
  for (const dir of dirs) {
    if (path.startsWith(`${dir}/`) && (best === null || dir.length > best.length)) best = dir;
  }
  return best;
}

/** A selection in an editor's terms: lines and columns from 1. */
export interface Selection {
  startLineNumber: number;
  startColumn: number;
  endLineNumber?: number;
  endColumn?: number;
}

/** The spot of a selection: the start of the file for none, and its end only on its own line. */
export function spotOf(s: Selection | undefined): Spot {
  if (!s) return { line: 1, column: 0 };
  const spot: Spot = { line: s.startLineNumber, column: s.startColumn - 1 };
  if (s.endLineNumber === s.startLineNumber && s.endColumn !== undefined) spot.end = s.endColumn - 1;
  return spot;
}
