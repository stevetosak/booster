/** What the Notes pane shows, worked out from the feed. No DOM, no React. */

import type { Kind, Note, Project, Session } from "./core";
import { kindNames, shortDir, tabTitle } from "./model";
import type { View } from "./ui";

/** The Project's open notes. */
export interface NoteGroup {
  project: string;
  notes: Note[];
}

/**
 * What the window shows, in words an agent reads: the frame of a note says
 * where the Operator was when they wrote it.
 */
export function contextOf(view: View, shown: Session | null, home: string, file?: { path: string; dir: string }): string {
  if (view === "board") return "the Board";
  if (view === "settings") return "Settings";
  if (file) return `the file "${file.path}" (in ${shortDir(file.dir, home)})`;
  if (!shown) return "";
  return `the session "${tabTitle(shown)}" (${kindNames[shown.kind]} in ${shortDir(shown.worktree ?? shown.dir, home)})`;
}

/** The open notes per Project, in the order of the Projects; a Project that is gone comes last. */
export function openByProject(notes: Note[], projects: Project[]): NoteGroup[] {
  const open = notes.filter((n) => !n.sent);
  const names = [...projects.map((p) => p.name), ...open.map((n) => n.project)];
  return [...new Set(names)].map((project) => ({ project, notes: open.filter((n) => n.project === project) })).filter((g) => g.notes.length > 0);
}

/** The sent notes, the last sent first. */
export function sentNotes(notes: Note[]): Note[] {
  return notes.filter((n) => n.sent).sort((a, b) => b.sent!.at.localeCompare(a.sent!.at));
}

export function openCount(notes: Note[] | undefined): number {
  return notes?.filter((n) => !n.sent).length ?? 0;
}

/** The open notes of each Project, as the rail counts them. */
export function openCounts(notes: Note[] | undefined): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const n of notes ?? []) if (!n.sent) counts[n.project] = (counts[n.project] ?? 0) + 1;
  return counts;
}

/** The sessions that can take a note: the agents of its Project. A shell would run it as commands. */
export function agentsFor(note: Note, sessions: Session[]): Session[] {
  return sessions.filter((s) => s.project === note.project && s.kind !== "shell");
}

/** The Project a new note is for: the one on the screen, else the last one used, else the first. */
export function projectFor(group: string, last: string, projects: Project[]): string {
  const known = (name: string) => projects.some((p) => p.name === name);
  if (known(group)) return group;
  if (known(last)) return last;
  return projects[0]?.name ?? "";
}

/**
 * The session a sent note went to: its tab's text while it is open, else the
 * title it had then. A new session had no title yet, so the core kept its kind.
 */
export function sentTo(note: Note, sessions: Session[]): string {
  const live = sessions.find((s) => s.id === note.sent?.session);
  if (live) return tabTitle(live);
  const title = note.sent?.title ?? "";
  return kindNames[title as Kind] ?? title;
}

/** A time as the clock shows it today, with the date on another day. */
export function clock(iso: string, now = new Date()): string {
  const t = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  const time = `${pad(t.getHours())}:${pad(t.getMinutes())}`;
  if (t.toDateString() === now.toDateString()) return time;
  return `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())} ${time}`;
}
