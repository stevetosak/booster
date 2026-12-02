/**
 * The matcher of the overlays: Search Everywhere, Switch Project, Recent and
 * New session's folders. It is VS Code's own Quick Open scorer, which the
 * editor package ships: word starts, camel case and path parts count, a query
 * of several words matches each word, and a quoted query matches as typed.
 * The scorer is an internal module of the pinned editor package, so this file
 * is its one user and the tests hold its ranking.
 */

import {
  compareItemsByFuzzyScore,
  prepareQuery,
  scoreItemFuzzy,
  type FuzzyScorerCache,
  type IItemAccessor,
} from "@codingame/monaco-vscode-api/vscode/vs/base/common/fuzzyScorer";

/** Where the typed letters are in a text, as [start, end) ranges. */
export type Marks = readonly { start: number; end: number }[];

/** What the matcher reads of an item. */
export interface Fields {
  /** What the row names, as a file's name. */
  label: string;
  /** What the row says beside it, as a file's folder. */
  description?: string;
  /** A file's whole path, which a query with a slash matches. */
  path?: string;
}

export interface Matched<T> {
  item: T;
  label: Marks;
  description: Marks;
}

const none: Marks = [];

/** How the letters of a word of the query may lie in a text. */
export type Mode =
  /** Anywhere in order, as for names and paths: "coro" finds codeRoom. */
  | "fuzzy"
  /** In one piece, as for prose: each word of the query is a part of a word. */
  | "words";

/**
 * The items that match a query, the best first, at most limit of them. With
 * no query every item matches, in its own order.
 */
export function matchItems<T>(items: readonly T[], query: string, fieldsOf: (item: T) => Fields, limit = Infinity, mode: Mode = "fuzzy"): Matched<T>[] {
  if (!query.trim()) return items.slice(0, limit).map((item) => ({ item, label: none, description: none }));
  const q = prepareQuery(query);
  const fields = new Map<T, Fields>();
  const read = (item: T) => {
    let f = fields.get(item);
    if (!f) fields.set(item, (f = fieldsOf(item)));
    return f;
  };
  const accessor: IItemAccessor<T> = {
    getItemLabel: (item) => read(item).label,
    getItemDescription: (item) => read(item).description,
    getItemPath: (item) => read(item).path,
  };
  const cache: FuzzyScorerCache = {};
  const fuzzy = mode === "fuzzy";
  const scored = items.map((item) => ({ item, score: scoreItemFuzzy(item, q, fuzzy, accessor, cache) })).filter((s) => s.score.score > 0);
  // The scorer's order puts a higher score first and uses its other rules only
  // between equal scores: the first rows are those at or above the limit's
  // score, and only they need its sort. Thousands of paths stay fast so.
  const least = scored.length > limit ? kthLargest(scored.map((s) => s.score.score), limit) : 0;
  const top = least > 0 ? scored.filter((s) => s.score.score >= least) : scored;
  top.sort((a, b) => compareItemsByFuzzyScore(a.item, b.item, q, fuzzy, accessor, cache));
  return top.slice(0, limit).map(({ item, score }) => ({ item, label: score.labelMatch ?? none, description: score.descriptionMatch ?? none }));
}

/** The k-th largest of the numbers, from 1. */
function kthLargest(numbers: number[], k: number): number {
  return Float64Array.from(numbers).sort().reverse()[k - 1];
}

/** A file's fields: its name as the label, its folder as the description. */
export function fileFields(path: string): Fields {
  const slash = path.lastIndexOf("/");
  return { label: path.slice(slash + 1), description: slash < 0 ? "" : path.slice(0, slash), path };
}

/** A text cut into its marked and unmarked parts, in order. */
export function parts(text: string, marks: Marks): { text: string; marked: boolean }[] {
  const out: { text: string; marked: boolean }[] = [];
  let at = 0;
  for (const m of [...marks].sort((a, b) => a.start - b.start)) {
    const start = Math.max(m.start, at);
    if (start >= m.end) continue;
    if (start > at) out.push({ text: text.slice(at, start), marked: false });
    out.push({ text: text.slice(start, m.end), marked: true });
    at = m.end;
  }
  if (at < text.length) out.push({ text: text.slice(at), marked: false });
  return out;
}
