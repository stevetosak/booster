/**
 * The usages of a symbol as the code room's popup lists them, in find in
 * files' terms: a hit per line with the symbol's columns on it, the
 * checkout's files first, each by path and line. A file of the checkout has
 * its path in it, one outside it its absolute path. No editor, no DOM.
 */

import type { Hit } from "../core";

/** Where a usage is: its file by its absolute path, and its range in lines and columns from 1. */
export interface UsagePlace {
  path: string;
  startLine: number;
  startColumn: number;
  endLine: number;
  endColumn: number;
}

/** The longest line the list shows whole; a longer one shows its part around its first usage, as the core cuts a hit. */
export const lineCut = 400;

/** The hits of the usages; lines gives a file's lines by its absolute path. */
export function usageHits(places: readonly UsagePlace[], dir: string, lines: (path: string) => readonly string[] | undefined): Hit[] {
  const byLine = new Map<string, { abs: string; path: string; line: number; columns: [number, number][] }>();
  for (const p of places) {
    const path = p.path.startsWith(`${dir}/`) ? p.path.slice(dir.length + 1) : p.path;
    const key = `${path}\n${p.startLine}`;
    let hit = byLine.get(key);
    if (!hit) {
      hit = { abs: p.path, path, line: p.startLine, columns: [] };
      byLine.set(key, hit);
    }
    const length = lines(p.path)?.[p.startLine - 1]?.length ?? p.endColumn - 1;
    hit.columns.push([p.startColumn - 1, p.endLine === p.startLine ? p.endColumn - 1 : length]);
  }
  const outside = (path: string) => path.startsWith("/");
  return [...byLine.values()]
    .sort((a, b) => Number(outside(a.path)) - Number(outside(b.path)) || a.path.localeCompare(b.path) || a.line - b.line)
    .map(({ abs, path, line, columns }) => {
      columns.sort((a, b) => a[0] - b[0]);
      const { text, ranges } = cut(lines(abs)?.[line - 1] ?? "", columns);
      return { path, line, text, ranges, columns };
    });
}

/** A long line's part around its first match, with "…" where it was cut, and the matches in it. */
export function cut(line: string, matches: readonly [number, number][]): { text: string; ranges: [number, number][] } {
  let from = 0;
  let to = line.length;
  if (line.length > lineCut) {
    from = Math.max(0, (matches[0]?.[0] ?? 0) - lineCut / 4);
    to = Math.min(line.length, from + lineCut);
    from = Math.max(0, Math.min(from, to - lineCut));
  }
  const before = from > 0 ? "…" : "";
  const after = to < line.length ? "…" : "";
  const shift = before.length - from;
  const ranges: [number, number][] = matches
    .filter(([s, e]) => e >= from && s <= to)
    .map(([s, e]) => [Math.max(s, from) + shift, Math.min(e, to) + shift]);
  return { text: before + line.slice(from, to) + after, ranges };
}
