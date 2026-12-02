/**
 * A checkout's changes as the window shows them: the Changes tool window, the
 * counts on the room switch and the tab strip, and the order of the review.
 * No DOM, no React.
 */

import { parentOf } from "./code";
import type { ChangedFile, Changes, Session } from "./core";
import { baseName, tabTitle } from "./model";

/** The list if it is of the checkout at dir: one of another checkout may still come after a switch. */
export function changesAt(c: Changes | null, dir: string | undefined): Changes | null {
  return c && dir && c.dir === dir ? c : null;
}

/** How many files changed, and how many lines they add and remove. */
export function totals(c: Changes): { files: number; added: number; removed: number } {
  return {
    files: c.files.length,
    added: c.files.reduce((n, f) => n + f.added, 0),
    removed: c.files.reduce((n, f) => n + f.removed, 0),
  };
}

/** One row of the Changes list. */
export interface ChangeRow {
  file: ChangedFile;
  name: string;
  /** The folder of a file whose name another changed file has too; "" for the others. */
  folder: string;
}

/** The rows of the list: the files by path, by name, with the folder of two files of one name. */
export function changeRows(c: Changes): ChangeRow[] {
  const names = c.files.map((f) => baseName(f.path));
  return c.files.map((file, i) => {
    const twin = names.indexOf(names[i]) !== names.lastIndexOf(names[i]);
    return { file, name: names[i], folder: twin ? parentOf(file.path) || "/" : "" };
  });
}

/** The names of the agents that run in the checkout at dir: they make its changes. */
export function agentsIn(dir: string, sessions: Session[]): string[] {
  return sessions.filter((s) => s.worktree === dir && s.kind !== "shell").map(tabTitle);
}

/**
 * The file a review goes on to from path: the next one in the list, or with
 * step -1 the one before; null at the end. A binary file has no review. A
 * path that is not in the list (any more) counts at its place by name.
 */
export function fileAfter(c: Changes, path: string, step: 1 | -1): string | null {
  const files = c.files.filter((f) => !f.binary).map((f) => f.path);
  const next = step > 0 ? files.find((p) => p > path) : files.reverse().find((p) => p < path);
  return next ?? null;
}

/** What a review's head says of its file: how it changed, and since when. */
export function reviewNote(c: Changes | null, path: string): string {
  if (!c) return "";
  const f = c.files.find((f) => f.path === path);
  if (!f) return c.since ? `no changes since ${c.since}` : "no changes that are not committed";
  const what = f.status === "modified" ? "changed" : f.status === "removed" ? "removed" : "new";
  return c.since ? `${what} since ${c.since}` : `${what}, not committed`;
}

/**
 * The one side a file's review shows alone, as JetBrains does: a file that is
 * new since the base has no left side, and a removed one no right side; a
 * split diff of either would set every line against one empty line.
 */
export function reviewSide(c: Changes | null, path: string): "added" | "removed" | undefined {
  const status = c?.files.find((f) => f.path === path)?.status;
  if (status === "removed") return "removed";
  return status === "added" || status === "untracked" ? "added" : undefined;
}

/** The first file the review of the whole list opens; null when none can be reviewed. */
export function firstToReview(c: Changes): string | null {
  return c.files.find((f) => !f.binary)?.path ?? null;
}
