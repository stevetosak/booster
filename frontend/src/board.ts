/**
 * What the Board shows: the columns, the groups of Inbox and of Done, the
 * Projects' chips, and what the Operator opened, filtered and picked on it. No
 * DOM, no React.
 */

import type { Card, Column, SortState, Topic } from "./core";
import { beforeWork, movedAt, nameOf, newestNote } from "./cards";
import { allParts, isTopic, projectsIn } from "./joined";
import { dayAndTime, dayOf, plural } from "./overview";

/** The cards of the Board and what its groups are made from. */
export interface BoardSource {
  /** Those of the feed, in the core's order; the archive is apart. */
  cards: readonly Card[];
  topics: readonly Topic[];
  /** What is wrong with where the cards lie. */
  problems: readonly string[];
  sort: SortState;
  /** The Projects' names in the Operator's order. */
  projects: readonly string[];
  /** The Project that the Operator works in or came from, whose chip goes first. */
  current: string;
}

/** What narrows the Board. */
export interface Filter {
  /** One Project's name; "" for all. */
  project: string;
  query: string;
}

export const noFilter: Filter = { project: "", query: "" };
export const isFiltered = (f: Filter) => f.project !== "" || f.query.trim() !== "";

/** Whether a card passes the filter: its words, its names, its topic and its Project are searched, and the same of the cards that it was made of. */
export function passes(c: Card, f: Filter, topics: readonly Topic[]): boolean {
  if (f.project && !projectsIn(c).includes(f.project)) return false;
  const query = f.query.trim().toLowerCase();
  if (!query) return true;
  const says = [topicOf(c, topics)?.name, c.task?.id, ...c.notes.map((n) => n.text), ...[c, ...allParts(c)].flatMap((x) => [x.title, x.goal, x.doneWhen, x.body, x.condition, x.project])];
  return says.some((t) => t?.toLowerCase().includes(query));
}

export const topicOf = (c: Card, topics: readonly Topic[]) => topics.find((t) => t.id === c.topic);

/** The cards of a column that pass the filter, in the core's order; those of Done the last closed first. */
export function inColumn(src: BoardSource, column: Column, f: Filter = noFilter): Card[] {
  const list = src.cards.filter((c) => c.column === column && passes(c, f, src.topics));
  return column === "done" ? list.sort((a, b) => Date.parse(movedAt(b)) - Date.parse(movedAt(a))) : list;
}

/* The groups of Inbox ---------------------------------------------------------------------------------------------- */

/** A group of cards, as a row that opens in place; or a card of Inbox that stands alone among them. */
export interface CardGroup {
  /** "new", "close", "later", "topic:<id>", or of Done "today", "week" and "before"; for a card that stands alone, its id. */
  id: string;
  kind: "new" | "topic" | "close" | "later" | "alone" | "days";
  name: string;
  /** What stands under its name. */
  about: string;
  /** Those that pass the filter. */
  cards: Card[];
  /** How many it has with those that do not. */
  all: number;
  /** When its newest note was written, in ms. */
  newest: number;
  /** Only the day of it is known. */
  newestDay?: boolean;
  /** The topic, and whether the Operator named it. */
  topic?: string;
  yours?: boolean;
}

const written = (c: Card) => Date.parse(newestNote(c)?.written ?? c.added ?? "") || 0;
const writtenOnADay = (c: Card) => !newestNote(c) && !!c.addedDay;
export const topicGroup = (topic: string) => `topic:${topic}`;

/** The group that a card of Inbox stands in: a mark waits for a yes first, and what the Operator placed is never new. */
export function groupOf(c: Card, src: Pick<BoardSource, "topics">): string {
  if (c.mark) return "close";
  if (c.later) return "later";
  if (topicOf(c, src.topics)) return topicGroup(c.topic!);
  return c.fresh && !c.yours?.includes("place") ? "new" : "alone";
}

/** Inbox from top to foot: New, the topics and the cards that stand alone with the newest note first, To close, Deferred. A group with no card that passes the filter is not there. */
export function inboxGroups(src: BoardSource, f: Filter, now: Date): CardGroup[] {
  const every = src.cards.filter((c) => c.column === "inbox").sort((a, b) => written(b) - written(a));
  const group = (id: string, kind: CardGroup["kind"], name: string, about: string, more: Partial<CardGroup> = {}): CardGroup => {
    const own = every.filter((c) => groupOf(c, src) === id);
    return { id, kind, name, about, cards: own.filter((c) => passes(c, f, src.topics)), all: own.length, newest: own[0] ? written(own[0]) : 0, newestDay: !!own[0] && writtenOnADay(own[0]), ...more };
  };
  const topics = src.topics.map((t) => group(topicGroup(t.id), "topic", t.name, t.about ?? "", { topic: t.id, yours: !!t.yours?.includes("name") }));
  const alone = every
    .filter((c) => groupOf(c, src) === "alone")
    .map((c): CardGroup => ({ id: c.id, kind: "alone", name: nameOf(c), about: "", cards: passes(c, f, src.topics) ? [c] : [], all: 1, newest: written(c), newestDay: writtenOnADay(c) }));
  const marked = (kind: "duplicate" | "built") => every.filter((c) => c.mark?.kind === kind).length;
  return [
    group("new", "new", "New", sortText(src.sort, now)),
    ...[...topics, ...alone].sort((a, b) => b.newest - a.newest),
    group("close", "close", "To close", [marked("duplicate") > 0 && plural(marked("duplicate"), "duplicate", "duplicates"), marked("built") > 0 && `${marked("built")} already built`].filter(Boolean).join(", ")),
    group("later", "later", "Deferred", "Ideas, not for now"),
  ].filter((g) => g.cards.length > 0);
}

/** When the new notes are sorted, or why they are not. */
export function sortText(sort: SortState, now: Date): string {
  if (sort.running) return "An agent sorts them now";
  const next = sort.next && (Date.parse(sort.next) <= now.getTime() ? "in a moment" : atTime(sort.next, now));
  if (sort.failed) return `The last sort failed: ${sort.failed.why}${next ? `. The next one starts ${next}` : ""}`;
  return next ? `An agent sorts them ${next}` : "Sorted when you say so";
}

/** "at 18:20" today, "yesterday 18:20", "12 Dec 18:20". */
function atTime(iso: string, now: Date): string {
  const text = dayAndTime(iso, now);
  return text.startsWith("today ") ? text.replace("today", "at") : text;
}

/* Done and the archive --------------------------------------------------------------------------------------------- */

const weekOf = (c: Card, now: Date) => {
  const at = new Date(movedAt(c));
  if (dayOf(at, now) === "today") return "today";
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6);
  return at >= midnight ? "week" : "before";
};

/** Done by when a card was closed: today, the rest of the last seven days, and the seven before them, after which a card goes to the archive. */
export function doneGroups(src: BoardSource, f: Filter, now: Date): CardGroup[] {
  const every = inColumn(src, "done");
  const names = { today: "Today", week: "This week", before: "Last week" };
  return (["today", "week", "before"] as const)
    .map((id): CardGroup => {
      const own = every.filter((c) => weekOf(c, now) === id);
      return { id, kind: "days", name: names[id], about: "", cards: own.filter((c) => passes(c, f, src.topics)), all: own.length, newest: 0 };
    })
    .filter((g) => g.cards.length > 0);
}

/** The archive of one Project, with its cards under their topics; the last closed card and its topic first. */
export interface ArchiveShelf {
  project: string;
  count: number;
  topics: { name: string; cards: Card[] }[];
}

export function archiveShelves(archive: readonly Card[], f: Filter, topics: readonly Topic[]): ArchiveShelf[] {
  const shelves: ArchiveShelf[] = [];
  for (const c of archive) {
    if (!passes(c, f, topics)) continue;
    let shelf = shelves.find((s) => s.project === c.project);
    if (!shelf) shelves.push((shelf = { project: c.project, count: 0, topics: [] }));
    const name = topicOf(c, topics)?.name ?? "On their own";
    let topic = shelf.topics.find((t) => t.name === name);
    if (!topic) shelf.topics.push((topic = { name, cards: [] }));
    topic.cards.push(c);
    shelf.count++;
  }
  return shelves;
}

/* Words and counts ------------------------------------------------------------------------------------------------- */

/** What stands under a column's title: what waits in it, in words. */
export function aboutColumn(src: BoardSource, column: Column, list: readonly Card[], working: number, now: Date): string {
  const some = (n: number, one: string, many: string) => n > 0 && plural(n, one, many);
  const words = (): (string | false | undefined)[] => {
    switch (column) {
      case "inbox": {
        const fresh = src.cards.filter((c) => c.column === "inbox" && groupOf(c, src) === "new").length;
        const last = src.sort.last && atTime(src.sort.last, now);
        return [fresh > 0 && `${fresh} new`, last && `${fresh > 0 ? "last sorted" : "sorted"} ${last}`];
      }
      case "ready":
        return [list.length > 1 && "in your order"];
      case "work":
        return [some(working, "agent works", "agents work")];
      case "you":
        return [some(list.filter((c) => c.work?.question).length, "question", "questions"), some(list.filter((c) => c.work?.result).length, "result", "results")];
      case "done":
        return [list.length > 0 && "14 days"];
    }
  };
  return words().filter(Boolean).join(", ");
}

/** The Projects with a card that is not done, the current one first, and how many each has. */
export function chips(src: BoardSource): { all: number; each: { project: string; count: number }[] } {
  const open = src.cards.filter((c) => c.column !== "done");
  const counts = openCounts(src.cards);
  const names = [...new Set([...src.projects.filter((p) => p === src.current), ...src.projects, ...open.flatMap(projectsIn)])].filter(Boolean);
  return { all: open.length, each: names.filter((p) => counts[p]).map((project) => ({ project, count: counts[project] })) };
}

/** The cards of each Project that are not done; one that was made of cards of several counts in each. */
export function openCounts(cards: readonly Card[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const c of cards) if (c.column !== "done") for (const p of projectsIn(c)) counts[p] = (counts[p] ?? 0) + 1;
  return counts;
}

export const forYou = (cards: readonly Card[]) => cards.filter((c) => c.column === "you").length;

/** The Projects of some cards, the one with the most first. */
export function projectsOf(cards: readonly Card[]): string[] {
  const counts = new Map<string, number>();
  for (const c of cards.flatMap((c) => [c, ...allParts(c)])) counts.set(c.project, (counts.get(c.project) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1]).map(([project]) => project);
}

/* What the Operator chose on it ------------------------------------------------------------------------------------ */

/** What is open, filtered and picked on the Board; the window keeps it while another place shows. */
export interface BoardState extends Filter {
  /** The open group of Inbox, and of Done: one of each at a time. */
  inbox: string | null;
  done: string | null;
  /** The Project whose shelf of the archive is open. */
  shelf: string | null;
  /** The groups that the Operator turned over since the filter changed. */
  flipped: readonly string[];
  /** The groups with a hit are open by themselves: only while Inbox then needs no scroll. */
  hitsFit: boolean;
  /** The cards picked together, in the order that they were picked. */
  picked: readonly string[];
  /** The card that is open beside its place, and what it is open for. */
  open: string | null;
  mode: CardMode;
}

/** The open card shows itself, takes changes, or asks what is missing in its result. */
export type CardMode = "read" | "edit" | "back";

export const firstBoard: BoardState = { ...noFilter, inbox: null, done: "today", shelf: null, flipped: [], hitsFit: true, picked: [], open: null, mode: "read" };

/** The archive's row in Done. */
export const archiveGroup = "archive";
/** The row of one Project in the archive. */
export const shelfGroup = (project: string) => `shelf:${project}`;
const inDone: readonly string[] = ["today", "week", "before", archiveGroup];

/** With a filter each group with a hit is open, or closed where they would not fit, and a click turns one over; with none, one group is. */
export function isOpen(group: string, state: BoardState): boolean {
  if (inDone.includes(group)) return state.done === group;
  return isFiltered(state) ? state.hitsFit !== state.flipped.includes(group) : state.inbox === group;
}

export type BoardChange =
  /** Another filter: its groups open by themselves again. */
  | { do: "narrow"; project?: string; query?: string }
  /** The groups with a hit do not fit, so they close. */
  | { do: "overflow" }
  /** Opens a group and closes the one that was open, or closes it. */
  | { do: "flip"; group: string }
  | { do: "shelf"; project: string }
  | { do: "pick"; card: string }
  | { do: "unpick" }
  /** Opens a card beside its place, or with null closes it. */
  | { do: "card"; card: string | null; mode?: CardMode }
  /** Opens the group that a card stands in, and takes away a filter that hides it. */
  | { do: "reveal"; card: Card };

export function changeBoard(state: BoardState, c: BoardChange, src: BoardSource, now = new Date()): BoardState {
  switch (c.do) {
    case "narrow":
      return { ...state, project: c.project ?? state.project, query: c.query ?? state.query, flipped: [], hitsFit: true };
    case "overflow":
      return { ...state, hitsFit: false };
    case "flip":
      return flip(state, c.group);
    case "shelf":
      return { ...state, shelf: state.shelf === c.project ? null : c.project };
    case "pick": {
      const card = src.cards.find((x) => x.id === c.card);
      if (!card || !beforeWork(card)) return state;
      return { ...state, picked: state.picked.includes(c.card) ? state.picked.filter((id) => id !== c.card) : [...state.picked, c.card] };
    }
    case "unpick":
      return { ...state, picked: [] };
    case "card":
      return { ...state, open: c.card, mode: c.mode ?? "read" };
    case "reveal":
      return reveal(state, c.card, src, now);
  }
}

function flip(state: BoardState, group: string): BoardState {
  if (inDone.includes(group)) return { ...state, done: state.done === group ? null : group };
  if (!isFiltered(state)) return { ...state, inbox: state.inbox === group ? null : group };
  if (state.flipped.includes(group)) return { ...state, flipped: state.flipped.filter((g) => g !== group) };
  return { ...state, flipped: state.hitsFit ? [...state.flipped, group] : [group] }; // closed ones open one at a time
}

function reveal(was: BoardState, c: Card, src: BoardSource, now: Date): BoardState {
  const state = passes(c, was, src.topics) ? was : { ...was, ...noFilter, flipped: [], hitsFit: true };
  if (c.archived) return { ...state, done: archiveGroup, shelf: c.project };
  if (c.column === "done") return { ...state, done: weekOf(c, now) };
  const group = c.column === "inbox" ? groupOf(c, src) : "alone";
  return group === "alone" || isOpen(group, state) ? state : flip(state, group);
}

/** Takes the cards as they are now: a card that nobody can pick any more leaves the choice, and the chip of a Project with no card goes. */
export function followBoard(state: BoardState, src: BoardSource): BoardState {
  const picked = state.picked.filter((id) => src.cards.some((c) => c.id === id && beforeWork(c)));
  const project = !state.project || src.cards.some((c) => c.project === state.project) ? state.project : "";
  if (picked.length === state.picked.length && project === state.project) return state;
  return { ...state, picked: picked.length === state.picked.length ? state.picked : picked, project };
}

/** The key that a card or a group's row has on the screen. */
export const rowKey = (group: string) => `row:${group}`;
/** What stands in Inbox for a card that goes back there: the card, or the row of the topic that it is again. */
export const keyInInbox = (c: Card) => (isTopic(c) && c.topic ? rowKey(topicGroup(c.topic)) : c.id);

/**
 * What gets the keys when these cards leave their place: the next one there, so
 * that several can be judged in a row; with none, what stands next in Inbox.
 */
export function nextTo(ids: readonly string[], src: BoardSource, state: BoardState, now: Date): string | null {
  const c = src.cards.find((x) => x.id === ids[0]);
  if (!c) return null;
  const beside = (list: readonly Card[]) => {
    const at = list.findIndex((x) => x.id === c.id);
    return at < 0 ? undefined : [...list.slice(at + 1), ...list.slice(0, at).reverse()].find((x) => !ids.includes(x.id))?.id;
  };
  if (c.column !== "inbox") return beside(inColumn(src, c.column, state)) ?? null;
  const groups = inboxGroups(src, state, now);
  const at = groups.findIndex((g) => g.cards.some((x) => x.id === c.id));
  const near = groups[at + 1] ?? groups[at - 1];
  return beside(groups[at]?.cards ?? []) ?? (near ? (near.kind === "alone" ? near.id : rowKey(near.id)) : null);
}

/** The cards and the rows on the screen, by their keys: where the arrow keys stop. */
export function stopsOf(src: BoardSource, state: BoardState, archive: readonly Card[] | null, now: Date): string[] {
  const ids = (cards: readonly Card[]) => cards.map((c) => c.id);
  const shown = (g: CardGroup) => (g.kind === "alone" ? [g.id] : [rowKey(g.id), ...(isOpen(g.id, state) ? ids(g.cards) : [])]);
  const shelves = archive && isOpen(archiveGroup, state) ? archiveShelves(archive, state, src.topics) : [];
  return [
    ...inboxGroups(src, state, now).flatMap(shown),
    ...(["ready", "work", "you"] as const).flatMap((id) => ids(inColumn(src, id, state))),
    ...doneGroups(src, state, now).flatMap(shown),
    rowKey(archiveGroup),
    ...shelves.flatMap((s) => [rowKey(shelfGroup(s.project)), ...(isFiltered(state) || state.shelf === s.project ? s.topics.flatMap((t) => ids(t.cards)) : [])]),
  ];
}

/** Where cards of Inbox can go: the topics that take all of them, on their own, and Deferred; not where all of them stand. */
export interface Destination {
  /** A topic's id, "later" or "alone"; "" for a new topic. */
  to: string;
  name: string;
  /** How many cards a topic has. */
  count?: number;
}

/** Whether a topic may have a card: one has cards that go to the Operator's other machines, or cards that stay here. */
export const takes = (t: Topic, c: Card) => !t.of || (t.of === "shared") === !!c.shared;

/** What a whole topic takes with it to Ready, and what of it stays in Inbox: the deferred cards, and those with a mark. */
export function topicCards(topic: string, cards: readonly Card[]): { go: Card[]; later: number; marked: number } {
  const all = cards.filter((c) => c.column === "inbox" && c.topic === topic);
  const marked = all.filter((c) => c.mark).length;
  return { go: all.filter((c) => !c.mark && !c.later), later: all.filter((c) => !c.mark && c.later).length, marked };
}

export function destinations(ids: readonly string[], query: string, src: BoardSource): Destination[] {
  const cards = src.cards.filter((c) => ids.includes(c.id));
  const here = (group: string) => cards.length > 0 && cards.every((c) => groupOf(c, src) === group);
  const count = (t: Topic) => src.cards.filter((c) => c.column === "inbox" && groupOf(c, src) === topicGroup(t.id)).length;
  const all = [
    ...src.topics.filter((t) => cards.every((c) => takes(t, c))).map((t) => ({ group: topicGroup(t.id), to: t.id, name: t.name, count: count(t) })),
    { group: "alone", to: "alone", name: "On its own", count: undefined },
    { group: "later", to: "later", name: "Deferred", count: undefined },
  ];
  const typed = query.trim();
  const found = all.filter((d) => !here(d.group) && d.name.toLowerCase().includes(typed.toLowerCase()));
  // Also a topic that takes only some of the cards has its name.
  const names = [...all, ...src.topics.filter((t) => cards.some((c) => takes(t, c)))].map((d) => d.name.toLowerCase());
  const made = typed && !names.includes(typed.toLowerCase()) ? [{ to: "", name: typed }] : [];
  return [...found.map(({ to, name, count }) => ({ to, name, ...(count === undefined ? {} : { count }) })), ...made];
}

