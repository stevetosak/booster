/** The window's state and how it changes. No DOM, no React. */

import type { Feed, Session } from "./core";
import { afterClose, folders, groupsOf, neighbor, nextWaiting, type Group } from "./model";
import { moveItem } from "./rail";

export type Dialog =
  | { kind: "switch" }
  /** With a note, the new agent gets it as its first prompt. */
  | { kind: "new"; group: string; dir?: string; note?: string }
  | { kind: "rename"; session: string }
  | { kind: "close"; session: string }
  /** A new note, or the open one to edit. */
  | { kind: "note"; note?: string }
  | { kind: "send"; note: string };

/** What the main area shows: the selected group's sessions, or the Board of every Project. */
export type View = "sessions" | "board";

export interface UI {
  feed: Feed | null;
  /** The selected group's key; on the Board, the group the Operator came from. */
  group: string;
  /** The chosen session of each group. */
  chosen: Record<string, string | undefined>;
  view: View;
  /** The Project rail is shown. */
  rail: boolean;
  /** The Notes pane on the Board is open; it starts folded. */
  notesPane: boolean;
  search: boolean;
  dialog: Dialog | null;
  /** A session to show as soon as the feed has it. */
  wanted: string;
}

export type Action =
  | { type: "feed"; feed: Feed }
  | { type: "group"; key: string }
  | { type: "session"; id: string }
  | { type: "tab"; index: number }
  | { type: "step"; step: number }
  | { type: "nextWaiting" }
  /** Opens the Board, or closes it when open is not given and it is open. */
  | { type: "view"; view: "board"; open?: boolean }
  /** Shows or hides the rail; without shown, the other way. */
  | { type: "rail"; shown?: boolean }
  /** Opens or folds the Notes pane; without shown, the other way. */
  | { type: "notesPane"; shown?: boolean }
  /** Puts a Project at a place in the rail at once; the next feed has the core's order. */
  | { type: "move"; name: string; to: number }
  | { type: "search"; open?: boolean }
  | { type: "dialog"; dialog: Dialog | null };

/** The window's state before the first feed: the Board, or the wanted session. */
export function initial(group: string, wanted: string, rail = true): UI {
  return { feed: null, group, chosen: {}, view: wanted ? "sessions" : "board", rail, notesPane: false, search: false, dialog: null, wanted };
}

export function groups(ui: UI): Group[] {
  return ui.feed ? groupsOf(ui.feed) : [];
}

export function currentGroup(ui: UI): Group | null {
  return groups(ui).find((g) => g.key === ui.group) ?? null;
}

/** The chosen session of the selected group. */
export function currentSession(ui: UI): Session | null {
  const group = currentGroup(ui);
  return group?.sessions.find((s) => s.id === ui.chosen[group.key]) ?? null;
}

/** The session on the screen: none while the Board covers it. */
export function shownSession(ui: UI): Session | null {
  return ui.view === "sessions" ? currentSession(ui) : null;
}

export function reduce(ui: UI, a: Action): UI {
  switch (a.type) {
    case "feed":
      return takeFeed(ui, a.feed);
    case "group":
      return { ...ui, group: a.key, view: "sessions", search: false, dialog: null };
    case "session":
      return show(ui, a.id);
    case "tab": {
      const s = currentGroup(ui)?.sessions[a.index];
      return s ? show(ui, s.id) : ui;
    }
    case "step": {
      const id = neighbor(idsOf(currentGroup(ui)?.sessions), currentSession(ui)?.id ?? null, a.step);
      return id ? show(ui, id) : ui;
    }
    case "nextWaiting": {
      const id = nextWaiting(groups(ui), shownSession(ui)?.id ?? null);
      return id ? show(ui, id) : ui;
    }
    case "view": {
      const open = a.open ?? ui.view !== a.view;
      return { ...ui, view: open ? a.view : "sessions", search: false, dialog: null };
    }
    case "rail":
      return { ...ui, rail: a.shown ?? !ui.rail };
    case "notesPane":
      return { ...ui, notesPane: a.shown ?? !ui.notesPane };
    case "move": {
      const from = ui.feed?.projects.findIndex((p) => p.name === a.name) ?? -1;
      if (!ui.feed || from < 0) return ui;
      return { ...ui, feed: { ...ui.feed, projects: moveItem(ui.feed.projects, from, a.to) } };
    }
    case "search":
      return { ...ui, search: shownSession(ui) !== null && (a.open ?? !ui.search) };
    case "dialog":
      return { ...ui, dialog: a.dialog };
  }
}

/** Shows a session, at once or as soon as the feed has it. */
function show(ui: UI, id: string): UI {
  const s = ui.feed?.sessions.find((s) => s.id === id);
  if (!s) return { ...ui, wanted: id };
  const group = s.project ?? folders;
  const search = ui.search && shownSession(ui)?.id === id;
  return { ...ui, group, chosen: { ...ui.chosen, [group]: id }, view: "sessions", search, dialog: null, wanted: "" };
}

function takeFeed(ui: UI, feed: Feed): UI {
  const before = groups(ui);
  const now = groupsOf(feed);
  const chosen: UI["chosen"] = {};
  for (const g of now) {
    const old = before.find((b) => b.key === g.key);
    chosen[g.key] = afterClose(idsOf(old?.sessions), idsOf(g.sessions), ui.chosen[g.key]);
  }
  // A selected group stays, also an empty one. One that the registry does not
  // have (any more) gives way to the first one with sessions.
  const known = now.some((g) => g.key === ui.group);
  const keep = known && (ui.feed !== null || ui.group !== folders);
  const group = keep ? ui.group : (now.find((g) => g.sessions.length > 0) ?? now[0]).key;
  const next: UI = { ...ui, feed, chosen, group, dialog: keepDialog(ui.dialog, feed) };
  if (shownSession(next)?.id !== shownSession(ui)?.id) next.search = false;
  return next.wanted && feed.sessions.some((s) => s.id === next.wanted) ? show(next, next.wanted) : next;
}

const idsOf = (sessions: Session[] | undefined) => sessions?.map((s) => s.id) ?? [];

/** A dialog about a session that is gone, or about a note that is gone or sent, closes. */
function keepDialog(d: Dialog | null, feed: Feed): Dialog | null {
  if (d && (d.kind === "rename" || d.kind === "close") && !feed.sessions.some((s) => s.id === d.session)) return null;
  const note = d && "note" in d ? d.note : undefined;
  if (note && !feed.notes?.some((n) => n.id === note && !n.sent)) return null;
  return d;
}
