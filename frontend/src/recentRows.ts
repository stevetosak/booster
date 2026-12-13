/**
 * Recent's rows: the sessions and files the Operator used last, and in its
 * Changed view the files the agents changed last. No DOM, no React.
 */

import type { Project, RecentList, Session, TouchedFile } from "./core";
import { fileFields } from "./match";

/** What the window shows now: a session, or the code room's file. */
export interface Here {
  session?: string;
  file?: { dir: string; path: string };
}

export type RecentRow =
  | { kind: "session"; id: string; session: Session }
  | { kind: "file"; id: string; project: string; dir: string; path: string; where: string };

export interface ChangedRow {
  id: string;
  file: TouchedFile;
  where: string;
}

/**
 * The sessions that still run and the files of checkouts that are still
 * there, newest first.
 */
export function recentRows(list: RecentList, sessions: Session[], projects: Project[]): RecentRow[] {
  const live = new Map(sessions.map((s) => [s.id, s]));
  const rows: { at: number; row: RecentRow }[] = [];
  for (const e of list.sessions) {
    const s = live.get(e.id);
    if (s) rows.push({ at: time(e.at), row: { kind: "session", id: `session:${s.id}`, session: s } });
  }
  for (const f of list.files) {
    const project = projects.find((p) => p.name === f.project);
    if (!project || !isCheckout(project, f.dir)) continue;
    rows.push({ at: time(f.at), row: { kind: "file", id: `file:${f.dir}:${f.path}`, project: f.project, dir: f.dir, path: f.path, where: fileWhere(project, f.dir, f.path) } });
  }
  // The sort is stable: rows of the same time keep the core's order.
  return rows.sort((a, b) => b.at - a.at).map((r) => r.row);
}

/** The row selected first: the second one when the first is what the window shows, so that Enter goes back. */
export function startAt(rows: RecentRow[], here: Here): number {
  const first = rows[0];
  if (!first || rows.length < 2) return 0;
  const shown = first.kind === "session" ? first.session.id === here.session : here.file?.dir === first.dir && here.file.path === first.path;
  return shown ? 1 : 0;
}

/** The Changed view's rows, in the core's order: the last changed first. */
export function changedRows(files: TouchedFile[], projects: Project[]): ChangedRow[] {
  return files.map((f) => {
    const project = projects.find((p) => p.name === f.project);
    return { id: `${f.dir}:${f.path}`, file: f, where: project ? fileWhere(project, f.dir, f.path) : f.project };
  });
}

/** Where a file is: its Project, the branch of a checkout that is not the main one, and its folder. */
export function fileWhere(project: Project, dir: string, path: string): string {
  const branch = dir === project.dir ? "" : (project.worktrees?.find((w) => w.dir === dir)?.branch ?? "");
  const folder = fileFields(path).description;
  return [branch ? `${project.name} (${branch})` : project.name, folder].filter(Boolean).join(", ");
}

function isCheckout(project: Project, dir: string): boolean {
  return dir === project.dir || (project.worktrees ?? []).some((w) => w.dir === dir && !w.prunable);
}

function time(iso: string): number {
  return Date.parse(iso) || 0;
}
