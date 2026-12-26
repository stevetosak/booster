/** The window's state and how it changes. No DOM, no React. */

import { changeBoard, firstBoard, followBoard, type BoardChange, type BoardSource, type BoardState } from "./board";
import { beforeWork } from "./cards";
import type { CloseQuestion } from "./closing";
import type { Card, Feed, Session, Share, SortState } from "./core";
import { afterClose, folders, groupsOf, hasCheckout, nextWaiting, placeAt, placeOf, type Group } from "./model";
import type { PastAt } from "./past";
import { moveItem } from "./railOrder";
import type { TranscriptAt } from "./transcriptText";
import type { Place, ViewId } from "./views";

export type Dialog =
  | { kind: "switch" }
  /** Adds a Project from a folder; first is what its field holds first. */
  | { kind: "addProject"; first: string }
  | { kind: "newAgent"; first: string }
  /** Adds several repositories of a folder; first is what its field holds first. */
  | { kind: "importProjects"; first: string }
  /** The repositories of kalfa's Agents that are no Project here; with a key, that one is chosen. */
  | { kind: "offers"; key?: string }
  /** With cards, the new agent gets them as its first prompt, in this order. */
  | { kind: "new"; group: string; dir?: string; cards?: readonly string[] }
  /** A session's name as a field: in its row of the Agents tree, in the room's bar when it has no row on the screen, or a shell's in its tab. */
  | { kind: "rename"; session: string }
  /** The menu of a session's row in the tree, or of a shell's tab, at the point of the right click. */
  | { kind: "sessionMenu"; session: string; x: number; y: number }
  /** The menu of a finished session's row in the tree. */
  | { kind: "finishedMenu"; finished: string; x: number; y: number }
  | { kind: "agentMenu"; agent: string; x: number; y: number }
  | { kind: "makeAgent"; project: string }
  | { kind: "removeAgent"; agent: string }
  | { kind: "restart" }
  /** The work of the other machines, with the chosen one by its key. */
  | { kind: "elsewhere"; work: string }
  /** Ends a session after a yes. */
  | CloseQuestion
  /** A new note, which becomes a card of Inbox. */
  | { kind: "note" }
  /** Cards for a running session, which gets them as one prompt in this order. */
  | { kind: "send"; cards: readonly string[] }
  /** The menu of a card, and of a group of Inbox. */
  | { kind: "cardMenu"; card: string; x: number; y: number }
  | { kind: "groupMenu"; cardGroup: string; x: number; y: number }
  /** Where cards of Inbox can go: the topics, on their own, and Deferred. */
  | { kind: "topics"; cards: readonly string[]; x: number; y: number }
  /** Another Project for a card. */
  | { kind: "cardProject"; card: string; x: number; y: number }
  /** The Projects whose chips do not fit on the Board's line. */
  | { kind: "boardProjects"; projects: readonly string[]; x: number; y: number }
  /** Deletes a closed card for good after a yes. */
  | { kind: "deleteCard"; card: string }
  /** Asks before the text of cards goes to the Operator's other machines. */
  | { kind: "share"; share: Share }
  /** What the Operator should know of where the cards lie, under the button that counts it. */
  | { kind: "cardProblems"; x: number; y: number }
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
  /** The code room's checkouts, under the button that names the one on the screen. */
  | { kind: "checkout"; x: number; y: number }
  /** The menu of a view: where it moves to. */
  | { kind: "viewMenu"; view: ViewId; x: number; y: number }
  /** The sessions that wrote in the checkout, under the button that names the one whose files have numbers. */
  | { kind: "writers"; x: number; y: number };

/** What the main area shows: the Board of cards, the Overview of every Project, the selected group's sessions, Settings, or the first setup. */
export type View = "sessions" | "board" | "overview" | "settings" | "setup";

/** A Project's two rooms: its agents' sessions, and the code of a checkout. */
export type Room = "agents" | "code";

/** A checkout that the code room shows in the place of the chosen session's. */
export interface PickedCheckout {
  /** Its Project's group. */
  group: string;
  dir: string;
  /** The group whose session was on the screen, to which the room switch goes back; none when the Operator came for the checkout alone. */
  back?: string;
}

export interface UI {
  /** What is open; its sessions are the agents', the shells are apart. */
  feed: Feed | null;
  /** The running shells, which only the Shells view shows. */
  shells: Session[];
  /** A shell that the Shells view is to show; a new object each time, so that the same one is shown again. */
  shell: { id: string } | null;
  /** The selected group's key; on the Board and on the Overview, the group the Operator came from. */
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
  /** The checkout the code room shows, and not the chosen session's, until the room or the group changes. */
  at: PickedCheckout | null;
  /** What is open, filtered and picked on the Board, and the card that is open over the window. */
  board: BoardState;
  search: boolean;
  /** The transcript that covers the terminal of the session on the screen, until the session, the room or the place changes. */
  transcript: TranscriptAt | null;
  /** The past sessions that cover the main area, until the Operator goes to a place. What they cover stays as it was, and so do the views beside it. */
  past: PastAt | null;
  /** The map of every Agent covers all but the strip and the dock, until the Operator folds it or goes to a place. What it covers stays as it was. */
  map: boolean;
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
  /** Opens the Board or the Overview; or closes it when open is not given and it is open. */
  | { type: "view"; view: "board" | "overview"; open?: boolean }
  /** Opens the Board at a card, which may be one of the archive. */
  | { type: "card"; card: Card }
  /** Changes what is open, filtered or picked on the Board. */
  | { type: "board"; change: BoardChange }
  /** Opens Settings, at a setting when one is given, or goes back to the view it opened over. */
  | { type: "settings"; open?: boolean; setting?: string }
  /** Opens the first setup, or goes from it to the Board. With first the window opens it by itself, which it does only while the Operator went nowhere yet. */
  | { type: "setup"; open: boolean; first?: boolean }
  /** Goes to a room of the Project; without room, to the other one. */
  | { type: "room"; room?: Room }
  /** Shows a Project's code room: with a session, at that session's checkout; with dir, at that checkout; else as it was. With pick, the room switch goes back to the session on the screen before. */
  | { type: "code"; group: string; session?: string; dir?: string; pick?: boolean }
  /** Puts a Project at a place in the rail at once; the next feed has the core's order. */
  | { type: "move"; name: string; to: number }
  | { type: "search"; open?: boolean }
  /** Shows a session's transcript in its room, or with none the terminal again. */
  | { type: "transcript"; at: TranscriptAt | null }
  /** Opens the list of all past sessions, narrowed to an Agent when one is given. */
  | { type: "past"; agent?: string }
  | { type: "narrowPast"; to: Partial<Pick<PastAt, "text" | "agent">> }
  /** Opens a past session. */
  | { type: "pastSession"; id: string }
  /** One step back: from a past session to the list that it was opened from, else to what the past sessions cover. */
  | { type: "leavePast" }
  /** Unfolds the map of every Agent, or folds it; without open, the other way. */
  | { type: "map"; open?: boolean }
  /** With only, it changes the dialog only while one of that kind is open. */
  | { type: "dialog"; dialog: Dialog | null; only?: Dialog["kind"] };

/** The window's state before the first feed: the Board, or the wanted session. */
export function initial(group: string, wanted: string): UI {
  return { feed: null, shells: [], shell: null, group, chosen: {}, view: wanted ? "sessions" : "board", back: "board", setting: null, room: "agents", at: null, board: firstBoard, search: false, transcript: null, past: null, map: false, dialog: null, wanted, main: "" };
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

/** The group whose session has the agents' room: in the code room, the one that the room switch goes back to. */
export function agentsGroup(ui: UI): Group | null {
  const key = ui.at?.back ?? ui.group;
  return groups(ui).find((g) => g.key === key) ?? null;
}

/** The session that has the agents' room; none in the code room when the Operator came for a checkout alone, as a click on a repository does. */
export function agentsSession(ui: UI): Session | null {
  const group = agentsGroup(ui);
  return group && (!ui.at || ui.at.back !== undefined) ? chosenOf(ui, group) : null;
}

/** A group's chosen session. */
export function chosenOf(ui: UI, group: Group): Session | null {
  return group.sessions.find((s) => s.id === ui.chosen[group.key]) ?? null;
}

const unsorted: SortState = { running: false };

/** The cards, with what the Board makes its groups from. */
export function boardSource(feed: Feed | null, group: string): BoardSource {
  return { cards: feed?.cards ?? [], topics: feed?.topics ?? [], problems: feed?.cardProblems ?? [], sort: feed?.sort ?? unsorted, projects: feed?.projects.map((p) => p.name) ?? [], current: group };
}

const sourceOf = (ui: UI) => boardSource(ui.feed, ui.group);

/** The room on the screen: none on the Board, on the Overview and in Settings; Folders has only the agents' room. */
export function roomOf(ui: UI): Room | null {
  if (ui.view !== "sessions") return null;
  return currentGroup(ui)?.project ? ui.room : "agents";
}

/** The place whose open views the window shows: the Board, the Overview, Settings, or the room on the screen. The setup has those of Settings, since an older booster refuses a settings file that names another place. */
export function viewPlace(ui: UI): Place {
  if (ui.view === "setup") return "settings";
  return ui.view === "sessions" ? roomOf(ui)! : ui.view;
}

/** The session on the screen: none while the Board, the Overview, Settings, the code room or the past sessions cover it. */
export function shownSession(ui: UI): Session | null {
  return roomOf(ui) === "agents" && !ui.past ? currentSession(ui) : null;
}

/** A Project's checkout on the screen, with its branch. */
export interface ProjectPlace {
  project: string;
  dir: string;
  branch: string;
}

/** The branch and folder that the window names for a group: in the code room those of the picked checkout, else the chosen session's. */
export function placeIn(ui: UI, group: Group): { branch: string; dir: string } {
  if (group.project && ui.at?.group === group.key) return placeAt(group.project, ui.at.dir);
  return placeOf(group, chosenOf(ui, group));
}

/** The checkout of the Project on the screen, in either room: the picked one, the chosen session's, else the Project's main one. */
export function projectPlace(ui: UI): ProjectPlace | null {
  const group = currentGroup(ui);
  if (roomOf(ui) === null || !group?.project) return null;
  return { project: group.project.name, ...placeIn(ui, group) };
}

/** The place whose shell the Shells view follows: the checkout on the screen, the folder of a session in no Project, else the home folder. */
export function followedPlace(ui: UI, home: string): string {
  const group = roomOf(ui) === null ? null : currentGroup(ui);
  return (group && placeIn(ui, group).dir) || home;
}

/** The checkout the code room shows, while it is on the screen. */
export function codePlace(ui: UI): ProjectPlace | null {
  return roomOf(ui) === "code" ? projectPlace(ui) : null;
}

/** What Esc does outside a terminal and a field: it folds the map, leaves the past sessions by a step, or the transcript, else it goes back to the Agent's main session. Null where the room has neither. */
export function escapeOf(ui: UI): Action | null {
  if (ui.map) return { type: "map", open: false };
  if (ui.past) return { type: "leavePast" };
  if (ui.view === "setup") return { type: "setup", open: false };
  if (roomOf(ui) !== "agents") return null;
  if (ui.transcript) return { type: "transcript", at: null };
  return ui.main ? { type: "session", id: ui.main } : null;
}

/** The actions that go to a place, which the past sessions and the map then cover no more; a session does it once it shows. */
const toPlace: readonly Action["type"][] = ["group", "view", "card", "settings", "setup", "room", "code"];

export function reduce(ui: UI, a: Action): UI {
  const went = change(ui, a);
  const changed = withoutCard(ui, a, went !== ui && toPlace.includes(a.type) ? { ...went, past: null, map: false } : went);
  const next = changed.transcript && shownSession(changed)?.id !== changed.transcript.session ? { ...changed, transcript: null } : changed;
  // The Board, the Overview and Settings cover the code room, which stays as it was.
  const left = next.at !== null && next.view === "sessions" && (roomOf(next) !== "code" || next.group !== next.at.group);
  if (!left) return next;
  const back = a.type === "room" && groups(next).some((g) => g.key === next.at!.back) ? next.at!.back! : next.group;
  return { ...next, at: null, group: back };
}

/** An open card belongs to what is on the screen beside it, so it closes when another place, room or session shows. */
function withoutCard(was: UI, a: Action, ui: UI): UI {
  const stays = a.type === "card" || a.type === "feed" || (ui.view === was.view && ui.room === was.room && shownSession(ui)?.id === shownSession(was)?.id);
  return stays || ui.board.open === null ? ui : { ...ui, board: { ...ui.board, open: null, mode: "read" } };
}

function change(ui: UI, a: Action): UI {
  switch (a.type) {
    case "feed":
      return takeFeed(ui, a.feed);
    case "group":
      // The Operator chose this Project, so the room switch stays in it.
      return { ...ui, group: a.key, at: ui.at && { group: ui.at.group, dir: ui.at.dir }, view: "sessions", search: false, dialog: null };
    case "session":
      return show(ui, a.id);
    case "main":
      return a.id === ui.main ? ui : { ...ui, main: a.id };
    case "nextWaiting": {
      const id = nextWaiting(groups(ui), shownSession(ui)?.id ?? null);
      return id ? show(ui, id) : ui;
    }
    case "view": {
      const open = a.open ?? (ui.past !== null || ui.map || ui.view !== a.view);
      return { ...ui, view: open ? a.view : "sessions", search: false, dialog: null };
    }
    case "card": {
      const shows = changeBoard(changeBoard(ui.board, { do: "reveal", card: a.card }, sourceOf(ui)), { do: "card", card: a.card.id }, sourceOf(ui));
      return { ...ui, view: "board", board: shows, search: false, dialog: null };
    }
    case "board":
      return { ...ui, board: changeBoard(ui.board, a.change, sourceOf(ui)) };
    case "settings": {
      const here = ui.view === "settings" && !ui.past && !ui.map;
      if (a.open ?? !here) {
        const back = ui.view === "settings" ? ui.back : ui.view;
        return { ...ui, view: "settings", back, setting: a.setting ? { key: a.setting } : null, search: false, dialog: null };
      }
      return here ? { ...ui, view: ui.back, setting: null, dialog: null } : ui;
    }
    case "setup": {
      if (!a.open) return ui.view === "setup" ? { ...ui, view: "board", dialog: null } : ui;
      if (a.first && (ui.view !== "board" || ui.past || ui.dialog || ui.wanted)) return ui;
      return { ...ui, view: "setup", search: false, dialog: null };
    }
    case "room": {
      if (roomOf(ui) === null || !currentGroup(ui)?.project) return ui;
      // The rename and the menu are of the room that the Operator leaves.
      const dialog = ui.dialog && inTheTree.includes(ui.dialog.kind) ? null : ui.dialog;
      return { ...ui, room: a.room ?? (ui.room === "code" ? "agents" : "code"), search: false, dialog };
    }
    case "code": {
      const group = groups(ui).find((g) => g.key === a.group);
      if (!group?.project) return ui;
      const chosen = a.session && group.sessions.some((s) => s.id === a.session) ? { ...ui.chosen, [group.key]: a.session } : ui.chosen;
      const kept = a.session || group.key !== ui.group ? null : ui.at;
      const at = a.dir ? { group: group.key, dir: a.dir, ...(a.pick ? { back: ui.at ? ui.at.back : roomOf(ui) === null ? undefined : ui.group } : {}) } : kept;
      return { ...ui, room: "code", group: group.key, chosen, at, view: "sessions", search: false, dialog: null };
    }
    case "move": {
      const from = ui.feed?.projects.findIndex((p) => p.name === a.name) ?? -1;
      if (!ui.feed || from < 0) return ui;
      return { ...ui, feed: { ...ui.feed, projects: moveItem(ui.feed.projects, from, a.to) } };
    }
    case "search":
      return { ...ui, search: shownSession(ui) !== null && !ui.transcript && (a.open ?? !ui.search) };
    case "transcript":
      return a.at ? { ...show(ui, a.at.session), transcript: a.at, search: false } : { ...ui, transcript: null };
    case "past":
      return { ...ui, past: { text: "", agent: a.agent ?? "", session: null, listed: true }, map: false, search: false, dialog: null };
    case "narrowPast":
      return ui.past ? { ...ui, past: { ...ui.past, ...a.to } } : ui;
    case "pastSession":
      return { ...ui, past: { ...(ui.past ?? { text: "", agent: "", listed: false }), session: a.id }, map: false, search: false, dialog: null };
    case "leavePast":
      return { ...ui, past: ui.past?.session && ui.past.listed ? { ...ui.past, session: null } : null };
    case "map":
      return { ...ui, map: a.open ?? !ui.map, search: false };
    case "dialog": {
      if (a.only && ui.dialog?.kind !== a.only) return ui;
      return { ...ui, dialog: ui.feed ? keepDialog(a.dialog, ui.feed, ui.shells) : a.dialog };
    }
  }
}

/** Shows a session, or a shell in the Shells view, at once or as soon as the feed has it. */
function show(ui: UI, id: string): UI {
  if (ui.shells.some((s) => s.id === id)) return { ...ui, shell: { id }, map: false, dialog: null, wanted: "" };
  const s = ui.feed?.sessions.find((s) => s.id === id);
  if (!s) return { ...ui, wanted: id };
  const search = ui.search && shownSession(ui)?.id === id;
  return { ...ui, ...chosenIn(ui, s), view: "sessions", room: "agents", search, transcript: null, past: null, map: false, dialog: null, wanted: "" };
}

/** A session's group, with the session chosen in it. */
function chosenIn(ui: UI, s: Session): Pick<UI, "group" | "chosen"> {
  const group = s.project ?? folders;
  return { group, chosen: { ...ui.chosen, [group]: s.id } };
}

/** Takes what is open now, the shells apart from the agents' sessions. */
function takeFeed(ui: UI, all: Feed): UI {
  const shells = all.sessions.filter((s) => s.kind === "shell");
  const feed = { ...all, sessions: all.sessions.filter((s) => s.kind !== "shell"), cards: kept(ui.feed?.cards, all.cards), topics: kept(ui.feed?.topics, all.topics) };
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
  const own = ui.at && now.find((g) => g.key === ui.at!.group)?.project;
  const at = own && hasCheckout(own, ui.at!.dir) ? ui.at : null;
  let next: UI = { ...ui, feed, shells, chosen, group, at, dialog: keepDialog(ui.dialog, feed, shells, ui.feed) };
  // The room is the main session's, which comes back when the session on the screen ends.
  const was = shownSession(ui)?.id;
  const still = feed.sessions.find((s) => s.id === was);
  const main = was !== undefined && !still && feed.sessions.find((s) => s.id === ui.main);
  if (main) next = { ...next, ...chosenIn(next, main) };
  // One in a new checkout gets its Project only with the next read of the Projects.
  if (still?.project && ui.group === folders) next = { ...next, ...chosenIn(next, still) };
  if (shownSession(next)?.id !== shownSession(ui)?.id) next.search = false;
  next.board = followBoard(ui.board, sourceOf(next));
  return next.wanted && all.sessions.some((s) => s.id === next.wanted) ? show(next, next.wanted) : next;
}

const idsOf = (sessions: Session[] | undefined) => sessions?.map((s) => s.id) ?? [];

/** The dialogs that stand at a session's row, and so go with the place on the screen. */
const inTheTree: readonly Dialog["kind"][] = ["rename", "sessionMenu", "finishedMenu", "agentMenu"];

/** A dialog about a session or a row that is gone, or about a card that is gone or that an agent works on now, closes. */
function keepDialog(d: Dialog | null, feed: Feed, shells: readonly Session[], before: Feed | null = null): Dialog | null {
  if (d?.kind === "finishedMenu" && !feed.finished?.some((s) => s.id === d.finished)) return null;
  if (d && "session" in d && ![...feed.sessions, ...shells].some((s) => s.id === d.session)) return null;
  const has = (f: Feed | null, id: string) => !!f?.cards?.some((c) => c.id === id);
  if (d && "card" in d && has(before, d.card) && !has(feed, d.card)) return null; // one of the archive is in no feed
  const about = d && "cards" in d ? (d.cards ?? []) : [];
  return about.every((id) => feed.cards?.some((c) => c.id === id && beforeWork(c))) ? d : null;
}

/**
 * A list of the feed with the items of before where nothing of them changed,
 * so that a change of one redraws only that one; the same list when none did.
 */
export function kept<T extends { id: string }>(before: T[] | undefined, now: T[] | undefined): T[] | undefined {
  if (!before || !now) return now;
  const old = new Map(before.map((x) => [x.id, x]));
  const list = now.map((x) => {
    const was = old.get(x.id);
    return was && JSON.stringify(was) === JSON.stringify(x) ? was : x;
  });
  return list.length === before.length && list.every((x, i) => x === before[i]) ? before : list;
}
