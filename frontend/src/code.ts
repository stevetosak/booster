/**
 * The code room's state, per checkout: the open files as tabs and the Files
 * tree. The texts live in the editor; this keeps what the window shows about
 * them. No DOM, no React, no editor.
 */

import type { Entry } from "./core";
import { afterClose, neighbor } from "./model";

/** An open file. */
export interface OpenFile {
  /** Its path in the checkout, slash-separated; absolute for a file outside the checkout. */
  path: string;
  /** The version on disk that the editor's text was read or saved as; "" until it is read. */
  version: string;
  /** "loading" until its text is in the editor; "error" when it cannot be opened. */
  state: "loading" | "ready" | "error";
  /** Why it cannot be opened, or why the last save failed. */
  error: string;
  /** The editor holds edits that are not saved. */
  dirty: boolean;
  saving: boolean;
  /**
   * The file on disk changed, or was removed, while the editor held edits:
   * the window saves it only once the Operator chooses whose text stays.
   */
  conflict: "" | "changed" | "removed";
  /** The tab shows the file's review: its text beside the text at the base of the checkout's changes. */
  review: boolean;
  /**
   * A review in the checkout's preview tab, which the next review of another
   * file takes, until the file is edited or the tab is kept.
   */
  preview: boolean;
  /** The base whose text the review holds; "" until one is read. */
  base: string;
  /** Why the text at that base cannot be read. */
  baseError: string;
}

/** The Files tree of a checkout: what each folder holds, and which are open. */
export interface Tree {
  /** A folder's entries ("" is the top); a folder not read yet is missing. */
  entries: Record<string, readonly Entry[]>;
  /** Why a folder cannot be read. */
  errors: Record<string, string>;
  /** The open folders, besides the top. */
  open: string[];
}

export interface CheckoutState {
  files: OpenFile[];
  /** The path of the file on the screen. */
  active: string | null;
  tree: Tree;
  /** What changed on disk and is not looked at yet: open files to read again, folders to list again. */
  stale: { files: string[]; folders: string[] };
}

/** The code room of each checkout, by its folder. */
export type Code = Record<string, CheckoutState>;

export type CodeAction =
  /** Opens a file's tab, or shows it, in the editor. */
  | { type: "open"; dir: string; path: string }
  /** Opens a file's tab, or shows it, as its review; a new tab is the preview tab. */
  | { type: "review"; dir: string; path: string }
  /** The preview tab stays: the next review opens a tab of its own. */
  | { type: "keep"; dir: string; path: string }
  | { type: "select"; dir: string; path: string }
  | { type: "tab"; dir: string; index: number }
  | { type: "step"; dir: string; step: number }
  | { type: "close"; dir: string; path: string }
  | { type: "loaded"; dir: string; path: string; version: string }
  | { type: "failed"; dir: string; path: string; error: string }
  | { type: "dirty"; dir: string; path: string; dirty: boolean }
  | { type: "saving"; dir: string; path: string }
  /** A save went through; dirty when the Operator typed while it ran. */
  | { type: "saved"; dir: string; path: string; version: string; dirty: boolean }
  /** The core refused a save: the file on disk is not the version it started from. */
  | { type: "refused"; dir: string; path: string; conflict: "changed" | "removed" }
  | { type: "saveFailed"; dir: string; path: string; error: string }
  /** The text on disk replaced the editor's. */
  | { type: "reloaded"; dir: string; path: string; version: string }
  /** An open file with edits changed or was removed on disk; "" when the disk has its version again. */
  | { type: "conflict"; dir: string; path: string; conflict: OpenFile["conflict"] }
  /** The Operator keeps the editor's text over the disk's: the next save goes over this version ("" for a removed file). */
  | { type: "base"; dir: string; path: string; version: string }
  /** The review holds the file's text at this base, or cannot read it. */
  | { type: "baseLoaded"; dir: string; path: string; base: string }
  | { type: "baseFailed"; dir: string; path: string; base: string; error: string }
  | { type: "listed"; dir: string; folder: string; entries: readonly Entry[] }
  | { type: "listFailed"; dir: string; folder: string; error: string }
  /** Opens or folds a folder; without open, the other way. */
  | { type: "folder"; dir: string; folder: string; open?: boolean }
  /** Opens the folders around a file, to show it in the tree. */
  | { type: "reveal"; dir: string; path: string }
  /** What the watch reported: these paths changed, or anything may have. */
  | { type: "changed"; dir: string; paths?: string[]; all?: boolean }
  /** The window looks at what changed: these files and folders are no longer stale. */
  | { type: "looked"; dir: string; files: string[]; folders: string[] };

/**
 * A file outside the checkout, as a definition in a library leads to one: its
 * path is absolute. It is read-only, and neither watched nor in the tree.
 */
export function isOutside(path: string): boolean {
  return path.startsWith("/");
}

export const emptyCheckout: CheckoutState = { files: [], active: null, tree: { entries: {}, errors: {}, open: [] }, stale: { files: [], folders: [] } };

export function checkoutOf(code: Code, dir: string): CheckoutState {
  return code[dir] ?? emptyCheckout;
}

const newFile = (path: string, review = false): OpenFile => ({
  path,
  version: "",
  state: "loading",
  error: "",
  dirty: false,
  saving: false,
  conflict: "",
  review,
  preview: review,
  base: "",
  baseError: "",
});

/** The preview tab that a review of path takes the place of: another file's, when path has no tab of its own. */
export function previewTaken(c: CheckoutState, path: string): string | null {
  if (c.files.some((f) => f.path === path)) return null;
  return c.files.find((f) => f.preview)?.path ?? null;
}

export function reduceCode(code: Code, a: CodeAction): Code {
  const c = checkoutOf(code, a.dir);
  const next = change(c, a);
  return next === c ? code : { ...code, [a.dir]: next };
}

function change(c: CheckoutState, a: CodeAction): CheckoutState {
  const paths = c.files.map((f) => f.path);
  const file = (path: string, edit: (f: OpenFile) => Partial<OpenFile>): CheckoutState => {
    const f = c.files.find((f) => f.path === path);
    const changes = f && edit(f);
    if (!f || !changes || Object.keys(changes).length === 0) return c;
    return { ...c, files: c.files.map((x) => (x === f ? { ...f, ...changes } : x)) };
  };
  switch (a.type) {
    case "open": {
      // The editor is no preview: the file is to be edited.
      const files = paths.includes(a.path) ? c.files.map((f) => (f.path === a.path && (f.review || f.preview) ? { ...f, review: false, preview: false } : f)) : [...c.files, newFile(a.path)];
      return { ...c, files, active: a.path };
    }
    case "review": {
      if (paths.includes(a.path)) return { ...c, files: c.files.map((f) => (f.path === a.path && !f.review ? { ...f, review: true } : f)), active: a.path };
      const taken = previewTaken(c, a.path);
      const files = taken ? c.files.map((f) => (f.path === taken ? newFile(a.path, true) : f)) : [...c.files, newFile(a.path, true)];
      return { ...c, files, active: a.path };
    }
    case "keep":
      return file(a.path, (f) => (f.preview ? { preview: false } : {}));
    case "select":
      return paths.includes(a.path) ? { ...c, active: a.path } : c;
    case "tab":
      return a.index < paths.length ? { ...c, active: paths[a.index] } : c;
    case "step": {
      const path = neighbor(paths, c.active, a.step);
      return path ? { ...c, active: path } : c;
    }
    case "close": {
      const files = c.files.filter((f) => f.path !== a.path);
      return { ...c, files, active: afterClose(paths, files.map((f) => f.path), c.active ?? undefined) ?? null };
    }
    case "loaded":
      return file(a.path, () => ({ state: "ready", version: a.version, error: "", dirty: false, conflict: "" }));
    case "failed":
      return file(a.path, () => ({ state: "error", error: a.error }));
    case "dirty":
      return file(a.path, (f) => (f.dirty === a.dirty ? {} : { dirty: a.dirty }));
    case "saving":
      return file(a.path, () => ({ saving: true }));
    case "saved":
      return file(a.path, () => ({ saving: false, version: a.version, dirty: a.dirty, error: "", conflict: "" }));
    case "refused":
      return file(a.path, () => ({ saving: false, conflict: a.conflict }));
    case "saveFailed":
      return file(a.path, () => ({ saving: false, error: a.error }));
    case "reloaded":
      return file(a.path, () => ({ version: a.version, dirty: false, conflict: "", error: "", state: "ready" }));
    case "conflict":
      return file(a.path, (f) => (f.conflict === a.conflict ? {} : { conflict: a.conflict }));
    case "base":
      return file(a.path, () => ({ version: a.version, conflict: "" }));
    case "baseLoaded":
      return file(a.path, () => ({ base: a.base, baseError: "" }));
    case "baseFailed":
      return file(a.path, () => ({ base: a.base, baseError: a.error }));
    case "listed": {
      const { [a.folder]: _, ...errors } = c.tree.errors;
      return { ...c, tree: { ...c.tree, entries: { ...c.tree.entries, [a.folder]: a.entries }, errors } };
    }
    case "listFailed":
      return { ...c, tree: { ...c.tree, errors: { ...c.tree.errors, [a.folder]: a.error } } };
    case "folder": {
      const open = a.open ?? !c.tree.open.includes(a.folder);
      const rest = c.tree.open.filter((f) => f !== a.folder);
      return { ...c, tree: { ...c.tree, open: open && a.folder ? [...rest, a.folder] : rest } };
    }
    case "reveal": {
      if (isOutside(a.path)) return c;
      const around = foldersAround(a.path).filter((f) => f && !c.tree.open.includes(f));
      return around.length ? { ...c, tree: { ...c.tree, open: [...c.tree.open, ...around] } } : c;
    }
    case "changed":
      return markStale(c, a.all ? null : (a.paths ?? []));
    case "looked":
      return {
        ...c,
        stale: { files: c.stale.files.filter((f) => !a.files.includes(f)), folders: c.stale.folders.filter((f) => !a.folders.includes(f)) },
      };
  }
}

/**
 * Marks what a change touches: the open files it names, and the folders that
 * the tree shows and that hold one of its paths. null is any change.
 */
function markStale(c: CheckoutState, paths: string[] | null): CheckoutState {
  const shown = shownFolders(c.tree);
  const files = c.files.map((f) => f.path).filter((p) => paths === null || paths.includes(p));
  const folders = paths === null ? shown : shown.filter((f) => paths.some((p) => parentOf(p) === f));
  if (files.length + folders.length === 0) return c;
  const add = (have: string[], more: string[]) => [...have, ...more.filter((x) => !have.includes(x))];
  return { ...c, stale: { files: add(c.stale.files, files), folders: add(c.stale.folders, folders) } };
}

/** The folder that holds a path: "" for one at the top. */
export function parentOf(path: string): string {
  const i = path.lastIndexOf("/");
  return i < 0 ? "" : path.slice(0, i);
}

/** The folders around a path, the top first: "a/b/c.go" has "", "a" and "a/b". */
export function foldersAround(path: string): string[] {
  const parts = path.split("/").slice(0, -1);
  return ["", ...parts.map((_, i) => parts.slice(0, i + 1).join("/"))];
}

/** The folders whose entries the tree shows: the top, and each open folder whose own folder shows. */
export function shownFolders(tree: Tree): string[] {
  return ["", ...tree.open.filter((f) => foldersAround(f).every((up) => up === "" || tree.open.includes(up)))];
}

/** The folders whose changes the window wants: those the tree shows, and those of the open files. */
export function watchedFolders(c: CheckoutState): string[] {
  const all = [...shownFolders(c.tree), ...c.files.filter((f) => !isOutside(f.path)).map((f) => parentOf(f.path))];
  return [...new Set(all)].sort();
}

/** One row of the Files tree. */
export interface Row {
  path: string;
  name: string;
  depth: number;
  dir: boolean;
  ignored: boolean;
  /** A folder that is open. */
  open: boolean;
  /** An open folder whose entries are not read yet. */
  loading: boolean;
  /** Why an open folder cannot be read. */
  error: string;
}

const byName = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

/** The rows of the tree as it shows: folders first, then files, each by name; an open folder's entries under it. */
export function treeRows(tree: Tree): Row[] {
  const rows: Row[] = [];
  const walk = (folder: string, depth: number) => {
    const entries = [...(tree.entries[folder] ?? [])].sort((a, b) => Number(!!b.dir) - Number(!!a.dir) || byName.compare(a.name, b.name));
    for (const e of entries) {
      const path = folder ? `${folder}/${e.name}` : e.name;
      const open = !!e.dir && tree.open.includes(path);
      const read = path in tree.entries;
      rows.push({ path, name: e.name, depth, dir: !!e.dir, ignored: !!e.ignored, open, loading: open && !read && !tree.errors[path], error: open ? (tree.errors[path] ?? "") : "" });
      if (open && read) walk(path, depth + 1);
    }
  };
  walk("", 0);
  return rows;
}

/** The open files that hold edits not saved. */
export function unsaved(c: CheckoutState): OpenFile[] {
  return c.files.filter((f) => f.dirty);
}

/** The open files the window may save now: with edits, read, not saving and not in a conflict. */
export function toSave(c: CheckoutState): OpenFile[] {
  return c.files.filter((f) => f.dirty && f.state === "ready" && !f.saving && !f.conflict && !isOutside(f.path));
}
