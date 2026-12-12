/**
 * The Notes place's list: which notes it shows, in which order, and what the
 * Operator chose in it. No DOM, no React.
 */

import type { Note } from "./core";
import { afterClose } from "./model";
import { closedNotes, isOpenNote, openByProject, type NoteGroup, type NotesSource } from "./notes";

/** What the Operator chose in the Notes place, which the window keeps while another place shows. */
export interface NotesState {
  /** The Project that a chip narrows the list to; null for every one. */
  only: string | null;
  /** The note on the right; null for the first of the list. */
  note: string | null;
  /** The notes picked together: none, or two and more. */
  picked: readonly string[];
  /** The sent and done notes show under their count. */
  unfolded: boolean;
  /** The note that was marked done last, which Undo brings back, until the Operator goes on. */
  undo: string | null;
}

export const firstNotes: NotesState = { only: null, note: null, picked: [], unfolded: false, undo: null };

export interface NotesList {
  /** A chip per Project with open notes, and how many it has. */
  chips: { project: string; count: number }[];
  /** The open notes of the list per Project. */
  groups: NoteGroup[];
  /** The sent and done notes of the list, also while they are folded. */
  closed: Note[];
  /** The notes of the rows on the screen, from top to bottom. */
  rows: Note[];
  /** The note on the right; none in an empty list. */
  shown: Note | undefined;
  /** The picked notes in the list's order, also those of a Project that a chip hides. */
  picked: Note[];
  /** The open notes that go to a session: the picked ones, else the one on the right. */
  chosen: Note[];
  /** The note that Undo brings back. */
  undo: Note | undefined;
}

export function notesList(src: NotesSource, state: NotesState): NotesList {
  const all = openByProject(src);
  const inList = (project: string) => state.only === null || state.only === project;
  const groups = all.filter((g) => inList(g.project));
  const closed = closedNotes(src.notes).filter((n) => inList(n.project));
  const rows = [...groups.flatMap((g) => g.notes), ...(state.unfolded ? closed : [])];
  const shown = rows.find((n) => n.id === state.note) ?? rows[0];
  const picked = all.flatMap((g) => g.notes).filter((n) => state.picked.includes(n.id));
  return {
    chips: all.map((g) => ({ project: g.project, count: g.notes.length })),
    groups,
    closed,
    rows,
    shown,
    picked,
    chosen: picked.length > 0 ? picked : shown && isOpenNote(shown) ? [shown] : [],
    undo: src.notes.find((n) => n.id === state.undo && n.done),
  };
}

export type NotesChange =
  /** Shows a note on the right, as a click does. */
  | { do: "show"; note: string }
  /** Picks an open note with the others, or takes it out, as Ctrl+click does. */
  | { do: "pick"; note: string }
  /** Ends the choice of several notes. */
  | { do: "clear" }
  /** Narrows the list to a Project; null for every one. */
  | { do: "narrow"; project: string | null }
  /** Shows the sent and done notes, or folds them. */
  | { do: "unfold" }
  /** A note was marked done. */
  | { do: "done"; note: string };

export function changeNotes(state: NotesState, c: NotesChange, src: NotesSource): NotesState {
  switch (c.do) {
    case "show":
      return { ...state, note: c.note, picked: [], undo: null };
    case "pick": {
      if (!src.notes.some((n) => n.id === c.note && isOpenNote(n))) return state;
      const was = notesList(src, state).chosen.map((n) => n.id);
      return settled({ ...state, undo: null, picked: was.includes(c.note) ? was.filter((id) => id !== c.note) : [...was, c.note] });
    }
    case "clear":
      return { ...state, picked: [] };
    case "narrow":
      return { ...state, only: c.project };
    case "unfold":
      return { ...state, unfolded: !state.unfolded };
    case "done":
      return { ...state, undo: c.note };
  }
}

/** One picked note is no choice of several: it is the one on the right. */
function settled(state: NotesState): NotesState {
  return state.picked.length === 1 ? { ...state, note: state.picked[0], picked: [] } : state;
}

/** Shows a note that was found elsewhere: the list opens as far as its row needs. */
export function openAt(state: NotesState, note: Note): NotesState {
  return { only: state.only === note.project ? state.only : null, note: note.id, picked: [], unfolded: state.unfolded || !isOpenNote(note), undo: null };
}

/** Comes to the current Project's notes: the one that was on the right when it is of this Project, else its first. A choice of several stays. */
export function openHere(state: NotesState, src: NotesSource): NotesState {
  if (!src.notes.some((n) => isOpenNote(n) && n.project === src.current)) return state;
  const only = state.only === src.current ? state.only : null;
  const ofIt = notesList(src, { ...state, only }).shown?.project === src.current;
  return { ...state, only, note: ofIt ? state.note : null };
}

/**
 * Takes the notes as they are now. A picked note that went out or is gone
 * leaves the choice; when the note on the right leaves the list, the one that
 * took its place shows.
 */
export function followNotes(state: NotesState, before: NotesSource, now: NotesSource): NotesState {
  const open = now.notes.filter(isOpenNote);
  const next = settled({
    ...state,
    picked: state.picked.filter((id) => open.some((n) => n.id === id)),
    only: open.some((n) => n.project === state.only) ? state.only : null,
  });
  const rows = notesList(now, next).rows.map((n) => n.id);
  if (next.note === null || rows.includes(next.note)) return next;
  const was = notesList(before, state);
  return { ...next, note: afterClose(was.rows.map((n) => n.id), rows, was.shown?.id) ?? null };
}

/** What a key does on a row: it goes to another row, and shows its note unless Ctrl is down, or it picks the note. */
export type RowKey = { go: string; show: boolean } | { pick: string };

export function rowKey(ev: { key: string; ctrlKey: boolean; shiftKey: boolean; altKey: boolean; metaKey: boolean }, rows: readonly string[], at: string): RowKey | null {
  if (ev.shiftKey || ev.altKey || ev.metaKey) return null;
  if (ev.key === " ") return { pick: at };
  const i = rows.indexOf(at);
  const to = { ArrowUp: i - 1, ArrowDown: i + 1, Home: 0, End: rows.length - 1 }[ev.key];
  if (i < 0 || to === undefined) return null;
  return { go: rows[Math.min(Math.max(to, 0), rows.length - 1)], show: !ev.ctrlKey };
}
