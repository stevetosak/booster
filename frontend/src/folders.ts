/**
 * New session's folders: those on disk whose path starts with what the
 * Operator typed, and the ones sessions started in before. No DOM, no React.
 */

import type { FolderChoice, RecentList } from "./core";
import type { Marks } from "./match";
import { fullDir, shortDir } from "./model";

export interface FolderRow {
  dir: string;
  /** The folder as it shows, with "~" for the home folder. */
  label: string;
  marks: Marks;
  /** It holds a git repository. */
  repo: boolean;
  /** The Project it is in. */
  project?: string;
  /** When a session started in it last; none for a folder found on disk. */
  used?: string;
}

/** The folder whose subfolders a typed path lists: the path itself when it ends with a slash, else its parent. */
export function parentOf(typed: string, home: string): string {
  const full = fullDir(typed, home);
  const slash = full.lastIndexOf("/");
  return slash <= 0 ? "/" : full.slice(0, slash);
}

/** The folders on disk, with the typed part of their last name marked. */
export function foundRows(typed: string, home: string, found: readonly FolderChoice[]): FolderRow[] {
  const full = fullDir(typed, home);
  const part = full.slice(full.lastIndexOf("/") + 1).toLowerCase();
  return found.map((f) => {
    const label = shortDir(f.dir, home);
    const start = label.lastIndexOf("/") + 1;
    const marked = part !== "" && label.slice(start).toLowerCase().startsWith(part);
    return { dir: f.dir, label, marks: marked ? [{ start, end: start + part.length }] : [], repo: !!f.repo, project: f.project };
  });
}

/** The folders used before under the typed path, newest first, without those already found on disk. */
export function usedRows(typed: string, home: string, used: RecentList["folders"], found: readonly FolderRow[]): FolderRow[] {
  const full = fullDir(typed, home).toLowerCase();
  const shown = shortDir(fullDir(typed, home), home);
  return used
    .filter((u) => u.dir.toLowerCase().startsWith(full) && !found.some((f) => f.dir === u.dir))
    .map((u) => {
      const label = shortDir(u.dir, home);
      const marked = shown !== "" && label.toLowerCase().startsWith(shown.toLowerCase());
      return { dir: u.dir, label, marks: marked ? [{ start: 0, end: shown.length }] : [], repo: false, used: u.at };
    });
}

/** What the field holds first: the folder with a slash at its end, so that the rows list its subfolders. */
export function firstText(dir: string, home: string): string {
  const shown = shortDir(dir, home);
  return shown.endsWith("/") ? shown : shown + "/";
}

/** A folder to start in, from what the field holds: absolute, with no slash at its end. */
export function startDir(text: string, home: string): string {
  const dir = fullDir(text, home);
  return dir.length > 1 ? dir.replace(/\/+$/, "") : dir;
}

/** The folder that holds the most Projects, where a new one most likely goes; the home folder when there are none. Of two that hold as many, the first Project's. */
export function projectsHome(dirs: readonly string[], home: string): string {
  const count = new Map<string, number>();
  let best = home;
  let most = 0;
  for (const dir of dirs) {
    const parent = dir.slice(0, dir.lastIndexOf("/")) || "/";
    const n = (count.get(parent) ?? 0) + 1;
    count.set(parent, n);
    if (n > most) [best, most] = [parent, n];
  }
  return best;
}

/** What the field of Add a Project holds first: a typed path as it is, else the typed name in the folder of the most Projects. */
export function addProjectText(typed: string, dirs: readonly string[], home: string): string {
  const t = typed.trim();
  return /^[~/]/.test(t) ? t : firstText(projectsHome(dirs, home), home) + t;
}
