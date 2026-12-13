/** The Operator's notes as the window names, sorts and counts them. No DOM, no React. */

import { plural } from "./overview";
import type { Kind, Note, Project, Session } from "./core";
import { kindNames, shortDir, tabTitle } from "./model";
import type { View } from "./ui";

/**
 * What the window shows, in words an agent reads: the frame of a note says
 * where the Operator was when they wrote it.
 */
export function contextOf(view: View, shown: Session | null, home: string, file?: { path: string; dir: string }): string {
  if (view === "overview") return "the Overview";
  if (view === "notes") return "Notes";
  if (view === "settings") return "Settings";
  if (file) return `the file "${file.path}" (in ${shortDir(file.dir, home)})`;
  if (!shown) return "";
  return `the session "${tabTitle(shown)}" (${kindNames[shown.kind]} in ${shortDir(shown.worktree ?? shown.dir, home)})`;
}

/** A Project's open notes. */
export interface NoteGroup {
  project: string;
  notes: Note[];
}

/** The notes, and the Projects in the order that the lists of notes have. */
export interface NotesSource {
  notes: readonly Note[];
  /** The Projects' names in the Operator's order. */
  projects: readonly string[];
  /** The Project that the Operator works in or came from, which goes first. */
  current: string;
}

/** The note waits to be sent: it is neither sent nor marked done. */
export function isOpenNote(n: Note): boolean {
  return !n.sent && !n.done;
}

/** The open notes per Project: the current one first, the others in their order, and one that is gone last. */
export function openByProject({ notes, projects, current }: NotesSource): NoteGroup[] {
  const open = notes.filter(isOpenNote);
  const names = new Set([...projects.filter((p) => p === current), ...projects, ...open.map((n) => n.project)]);
  return [...names].map((project) => ({ project, notes: open.filter((n) => n.project === project) })).filter((g) => g.notes.length > 0);
}

/** When a note was sent or marked done; "" while it is open. */
export function closedAt(n: Note): string {
  return n.sent?.at ?? n.done ?? "";
}

/** The sent notes and the done ones, the last closed first. */
export function closedNotes(notes: readonly Note[]): Note[] {
  return notes.filter((n) => !isOpenNote(n)).sort((a, b) => Date.parse(closedAt(b)) - Date.parse(closedAt(a)));
}

/** How many of the notes are sent and how many are done, in words: "3 sent, 1 done"; "" for none. */
export function closedText(closed: readonly Note[]): string {
  const sent = closed.filter((n) => n.sent).length;
  return [sent > 0 && `${sent} sent`, closed.length > sent && `${closed.length - sent} done`].filter(Boolean).join(", ");
}

/** How many notes are open and how many are closed, in words: "8 open notes, 1 sent". */
export function notesCount(notes: readonly Note[]): string {
  const closed = notes.filter((n) => !isOpenNote(n));
  return [plural(notes.length - closed.length, "open note", "open notes"), closedText(closed)].filter(Boolean).join(", ");
}

/** The open notes of each Project, as the Projects view counts them. */
export function openCounts(notes: readonly Note[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const n of notes) if (isOpenNote(n)) counts[n.project] = (counts[n.project] ?? 0) + 1;
  return counts;
}

/** The sessions that can take the notes: the agents of their Projects. A shell would run them as commands. */
export function agentsFor(notes: readonly Note[], sessions: Session[]): Session[] {
  return sessions.filter((s) => s.kind !== "shell" && notes.some((n) => n.project === s.project));
}

/** What goes to an agent, in words: "the note", "3 notes". */
export function notesText(count: number): string {
  return count === 1 ? "the note" : `${count} notes`;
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
