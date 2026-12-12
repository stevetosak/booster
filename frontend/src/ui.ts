/** The window's state and how it changes. No DOM, no React. */

import type { Feed, Session } from "./core";
import { afterClose, folders, groupsOf, nextWaiting, placeOf, type Group } from "./model";
import { moveItem } from "./rail";
import type { Place, ViewId } from "./views";

export type Dialog =
  | { kind: "switch" }
  /** Adds a Project from a folder; first is what its field holds first. */
  | { kind: "addProject"; first: string }
  /** With a note, the new agent gets it as its first prompt. */
  | { kind: "new"; group: string; dir?: string; note?: string }
  /** A session's name as a field: in its row of the Agents tree, or in the room's bar when it has no row on the screen. */
  | { kind: "rename"; session: string }
  /** The menu of a session's row in the tree, at the point of the right click. */
  | { kind: "sessionMenu"; session: string; x: number; y: number }
  /** Ends a session after a yes. */
  | { kind: "close"; session: string }
  /** A new note, or the open one to edit. */
  | { kind: "note"; note?: string }
  | { kind: "send"; note: string }
  /** A turn's answer of the code room's thread of Ask about code, as a draft for an agent. */
  | { kind: "sendAnswer"; turn: number }
  /** A file tab whose edits cannot be saved now. */
  | { kind: "closeFile"; dir: string; path: string }
  | { kind: "everywhere" }
  | { kind: "recent" }
  /** Find in files, in the code room's checkout. */
  | { kind: "find" }
  /** The usages of a symbol, from the code room's editor. */
  | { kind: "usages" }
  /** The menu of a view: where it moves to. */
  | { kind: "viewMenu"; view: ViewId; x: number; y: number };

/** What the main area shows: the selected group's sessions, the Board of every Project, or Settings. */
export type View = "sessions" | "board" | "settings";

/** A Project's two rooms: its agents' sessions, and the code of a checkout. */
export type Room = "agents" | "code";

export interface UI {
  feed: Feed | null;
  /** The selected group's key; on the Board, the group the Operator came from. */
  group: string;
  /** The chosen session of each group. */
  chosen: Record<string, string | undefined>;
  view: View;
  /** The view that Settings goes back to. */
  back: Exclude<View, "settings">;
  /** The setting that Settings opened at; a new object each time, so that the same one is found again. */
  setting: { key: string } | null;
  /** The room a Project shows; Folders has only the agents' room. */
  room: Room;
  /** The group whose main checkout the code room shows, and not the chosen session's, until the room or the group changes. */
  atMain: string | null;
  /** The Notes pane on the Board is open; it starts folded. */
  notesPane: boolean;
  search: boolean;
  dialog: Dialog | null;
  /** A session to show as soon as the feed has it. */
  wanted: string;
  /** The main session of the Agent whose room it is, which takes the place of a session that ends; "" for none. */
  main: string;
}

export type Action =
  | { type: "feed"; feed: Feed }
  | { type: "group"; key: string }
  | { type: "session"; id: string }
  /** Says which session is the main one of the Agent whose room it is; "" for none. */
  | { type: "main"; id: string }
  | { type: "nextWaiting" }
  /** Opens the Board, or closes it when open is not given and it is open. */
  | { type: "view"; view: "board"; open?: boolean }
  /** Opens Settings, at a setting when one is given, or goes back to the view it opened over. */
  | { type: "settings"; open?: boolean; setting?: string }
  /** Goes to a room of the Project; without room, to the other one. */
  | { type: "room"; room?: Room }
  /** Shows a Project's code room: with a session, at that session's checkout; with main, at the main checkout; else as it was. */
  | { type: "code"; group: string; session?: string; main?: boolean }
  /** Opens or folds the Notes pane; without shown, the other way. */
  | { type: "notesPane"; shown?: boolean }
  /** Puts a Project at a place in the rail at once; the next feed has the core's order. */
  | { type: "move"; name: string; to: number }
  | { type: "search"; open?: boolean }
  /** With only, it changes the dialog only while one of that kind is open. */
  | { type: "dialog"; dialog: Dialog | null; only?: Dialog["kind"] };

/** The window's state before the first feed: the Board, or the wanted session. */
export function initial(group: string, wanted: string): UI {
  return { feed: null, group, chosen: {}, view: wanted ? "sessions" : "board", back: "board", setting: null, room: "agents", atMain: null, notesPane: false, search: false, dialog: null, wanted, main: "" };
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
  return group ? chosenOf(ui, group) : null;
}

/** The session whose checkout the window shows: none while the code room shows the group's main checkout. */
export function checkoutSession(ui: UI): Session | null {
  return ui.atMain === ui.group ? null : currentSession(ui);
}

/** A group's chosen session. */
export function chosenOf(ui: UI, group: Group): Session | null {
  return group.sessions.find((s) => s.id === ui.chosen[group.key]) ?? null;
}

/** The room on the screen: none on the Board and in Settings; Folders has only the agents' room. */
export function roomOf(ui: UI): Room | null {
  if (ui.view !== "sessions") return null;
  return currentGroup(ui)?.project ? ui.room : "agents";
}

/** The place whose open views the window shows: the Board, Settings, or the room on the screen. */
export function viewPlace(ui: UI): Place {
  return roomOf(ui) ?? (ui.view === "settings" ? "settings" : "board");
}

/** The session on the screen: none while the Board, Settings or the code room covers it. */
export function shownSession(ui: UI): Session | null {
  return roomOf(ui) === "agents" ? currentSession(ui) : null;
}

/** A Project's checkout on the screen, with its branch. */
export interface ProjectPlace {
  project: string;
  dir: string;
  branch: string;
}

/** The checkout of the Project on the screen, in either room: the chosen session's, else the Project's main one. */
export function projectPlace(ui: UI): ProjectPlace | null {
  const group = currentGroup(ui);
  if (roomOf(ui) === null || !group?.project) return null;
  return { project: group.project.name, ...placeOf(group, checkoutSession(ui)) };
}

/** The checkout the code room shows, while it is on the screen. */
export function codePlace(ui: UI): ProjectPlace | null {
  return roomOf(ui) === "code" ? projectPlace(ui) : null;
}

export function reduce(ui: UI, a: Action): UI {
  const next = change(ui, a);
  // The Board and Settings cover the code room, which stays as it was.
  const left = next.atMain !== null && next.view === "sessions" && (roomOf(next) !== "code" || next.group !== next.atMain);
  return left ? { ...next, atMain: null } : next;
}

function change(ui: UI, a: Action): UI {
  switch (a.type) {
    case "feed":
      return takeFeed(ui, a.feed);
    case "group":
      return { ...ui, group: a.key, view: "sessions", search: false, dialog: null };
    case "session":
      return show(ui, a.id);
    case "main":
      return a.id === ui.main ? ui : { ...ui, main: a.id };
    case "nextWaiting": {
      const id = nextWaiting(groups(ui), shownSession(ui)?.id ?? null);
      return id ? show(ui, id) : ui;
    }
    case "view": {
      const open = a.open ?? ui.view !== a.view;
      return { ...ui, view: open ? a.view : "sessions", search: false, dialog: null };
    }
    case "settings": {
      const here = ui.view === "settings";
      if (a.open ?? !here) {
        const back = ui.view === "settings" ? ui.back : ui.view;
        return { ...ui, view: "settings", back, setting: a.setting ? { key: a.setting } : null, search: false, dialog: null };
      }
      return here ? { ...ui, view: ui.back, setting: null, dialog: null } : ui;
    }
    case "room": {
      if (roomOf(ui) === null || !currentGroup(ui)?.project) return ui;
      // The rename and the menu are of the room that the Operator leaves.
      const dialog = ui.dialog?.kind === "rename" || ui.dialog?.kind === "sessionMenu" ? null : ui.dialog;
      return { ...ui, room: a.room ?? (ui.room === "code" ? "agents" : "code"), search: false, dialog };
    }
    case "code": {
      const group = groups(ui).find((g) => g.key === a.group);
      if (!group?.project) return ui;
      const chosen = a.session && group.sessions.some((s) => s.id === a.session) ? { ...ui.chosen, [group.key]: a.session } : ui.chosen;
      const atMain = a.main ? group.key : a.session ? null : ui.atMain;
      return { ...ui, room: "code", group: group.key, chosen, atMain, view: "sessions", search: false, dialog: null };
    }
    case "notesPane":
      return { ...ui, notesPane: a.shown ?? !ui.notesPane };
    case "move": {
      const from = ui.feed?.projects.findIndex((p) => p.name === a.name) ?? -1;
      if (!ui.feed || from < 0) return ui;
      return { ...ui, feed: { ...ui.feed, projects: moveItem(ui.feed.projects, from, a.to) } };
    }
    case "search":
      return { ...ui, search: shownSession(ui) !== null && (a.open ?? !ui.search) };
    case "dialog": {
      if (a.only && ui.dialog?.kind !== a.only) return ui;
      return { ...ui, dialog: ui.feed ? keepDialog(a.dialog, ui.feed) : a.dialog };
    }
  }
}

/** Shows a session, at once or as soon as the feed has it. */
function show(ui: UI, id: string): UI {
  const s = ui.feed?.sessions.find((s) => s.id === id);
  if (!s) return { ...ui, wanted: id };
  const search = ui.search && shownSession(ui)?.id === id;
  return { ...ui, ...chosenIn(ui, s), view: "sessions", room: "agents", search, dialog: null, wanted: "" };
}

/** A session's group, with the session chosen in it. */
function chosenIn(ui: UI, s: Session): Pick<UI, "group" | "chosen"> {
  const group = s.project ?? folders;
  return { group, chosen: { ...ui.chosen, [group]: s.id } };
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
  let next: UI = { ...ui, feed, chosen, group, dialog: keepDialog(ui.dialog, feed) };
  // The room is the main session's, which comes back when the session on the screen ends.
  const was = shownSession(ui)?.id;
  const ended = was !== undefined && !feed.sessions.some((s) => s.id === was);
  const main = ended && feed.sessions.find((s) => s.id === ui.main);
  if (main) next = { ...next, ...chosenIn(next, main) };
  if (shownSession(next)?.id !== shownSession(ui)?.id) next.search = false;
  return next.wanted && feed.sessions.some((s) => s.id === next.wanted) ? show(next, next.wanted) : next;
}

const idsOf = (sessions: Session[] | undefined) => sessions?.map((s) => s.id) ?? [];

/** A dialog about a session that is gone, or about a note that is gone or sent, closes. */
function keepDialog(d: Dialog | null, feed: Feed): Dialog | null {
  if (d && "session" in d && !feed.sessions.some((s) => s.id === d.session)) return null;
  const note = d && "note" in d ? d.note : undefined;
  if (note && !feed.notes?.some((n) => n.id === note && !n.sent)) return null;
  return d;
}
