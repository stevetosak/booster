/**
 * Where the views are: each slot's views, the open view of each slot in each
 * place, and the sizes of the sides and the bottom panel. The settings file
 * holds it under "layout"; the window writes it there at each change, and
 * reads a hand edit of it. No DOM, no React.
 */

import { isSlot, isView, places, slots, viewOf, views, type Place, type Slot, type ViewId } from "./views";

export interface Sizes {
  /** The widths of the sides, in px. */
  left: number;
  right: number;
  /** The share of a side's height that its top slot gets when both of its slots show a view. */
  leftSplit: number;
  rightSplit: number;
  /** The height of the bottom panel, in px. */
  bottom: number;
}

export interface Layout {
  /** Each slot's views, in the order of their buttons; every view is in one slot. */
  slots: Record<Slot, ViewId[]>;
  /** The open view of each slot, in each place. */
  open: Record<Place, Record<Slot, ViewId | null>>;
  size: Sizes;
}

/** The sizes a drag can give, as the settings file's schema allows them. */
export const limits: Record<keyof Sizes, { min: number; max: number }> = {
  left: { min: 200, max: 520 },
  right: { min: 200, max: 520 },
  leftSplit: { min: 0.2, max: 0.8 },
  rightSplit: { min: 0.2, max: 0.8 },
  bottom: { min: 100, max: 520 },
};

/** The right side is as wide as a line of the Activity feed needs to say what it is about. */
const startSize: Sizes = { left: 276, right: 340, leftSplit: 0.55, rightSplit: 0.5, bottom: 200 };

/** The views each place opens with, by the slot they start in. */
const startOpen: Record<Place, Partial<Record<Slot, ViewId>>> = {
  board: { leftTop: "agents" },
  overview: { leftTop: "agents" },
  agents: { leftTop: "agents", rightTop: "activity", bottom: "shells" },
  code: { leftTop: "files" },
  settings: {},
};

/**
 * The name of each place under "open" in the settings file. An older booster
 * knows these names and refuses the whole file for another one, so the Overview
 * keeps the one it had before, and the Board has that of the Notes, whose place
 * it took. The Cards view has the name of the Notes view for the same reason.
 */
const nameInFile: Record<Place, string> = { board: "notes", overview: "board", agents: "agents", code: "code", settings: "settings" };
const cardsInFile = "notes";
const viewInFile = (id: ViewId): string => (id === "cards" ? cardsInFile : id);
const viewFromFile = (id: unknown): unknown => (id === cardsInFile ? "cards" : id);

/** The value of the file with the window's own names of the views. */
function fromFile(r: Record<string, unknown>): Record<string, unknown> {
  const named = (o: unknown) => (isRecord(o) ? Object.fromEntries(Object.entries(o).map(([slot, id]) => [slot, viewFromFile(id)])) : o);
  return {
    ...r,
    ...(isRecord(r.slots) ? { slots: Object.fromEntries(Object.entries(r.slots).map(([slot, ids]) => [slot, Array.isArray(ids) ? ids.map(viewFromFile) : ids])) } : {}),
    ...(isRecord(r.open) ? { open: Object.fromEntries(Object.entries(r.open).map(([place, o]) => [place, named(o)])) } : {}),
  };
}

/**
 * The layout of the settings' "layout" value. What it does not name is as at
 * the start: a view in no slot goes to its own slot, a place it does not name
 * opens its first views, a size it does not give is the first one. An id
 * booster does not know is left out.
 */
export function readLayout(raw: unknown): Layout {
  const r = withNew("shells", withNew("activity", withAgents(fromFile(record(raw)))));
  const given = record(r.slots);
  const inSlots = noViews();
  const placed = new Set<ViewId>();
  for (const slot of slots) {
    for (const id of Array.isArray(given[slot]) ? given[slot] : []) {
      if (isView(id) && !placed.has(id)) {
        inSlots[slot].push(id);
        placed.add(id);
      }
    }
  }
  for (const v of views) if (!placed.has(v.id)) inSlots[v.home].push(v.id);
  const open = record(r.open);
  return {
    slots: inSlots,
    open: Object.fromEntries(places.map((p) => {
      const named = open[nameInFile[p]];
      return [p, readOpen(inSlots, isRecord(named) ? named : startOpen[p])];
    })) as Layout["open"],
    size: readSizes(record(r.size)),
  };
}

/**
 * A layout that a window wrote before there was an Agents view: it names
 * Projects in a slot and Agents in none. Agents then takes the place of
 * Projects, the rail's, and opens where Projects was open; the rest stays, and
 * Projects is the next button. The next change of the layout writes both.
 */
function withAgents(r: Record<string, unknown>): Record<string, unknown> {
  const given = record(r.slots);
  const rail = namedIn(given, "projects");
  if (!rail || namedIn(given, "agents")) return r;
  const list = (given[rail] as unknown[]).flatMap((id) => (id === "projects" ? ["agents", id] : [id]));
  const open = Object.entries(record(r.open)).map(([place, o]) => [place, isRecord(o) && o[rail] === "projects" ? { ...o, [rail]: "agents" } : o]);
  return { ...r, slots: { ...given, [rail]: list }, ...(isRecord(r.open) ? { open: Object.fromEntries(open) } : {}) };
}

/**
 * A layout that a window wrote before there was a view that the agents' room
 * opens with, Activity or Shells: it names every other view in a slot, Ask
 * about code too, and the new one in none. The new view then goes first in its
 * own slot, and opens in the agents' room unless the Operator has another view
 * open there; the rest stays.
 */
function withNew(id: ViewId, r: Record<string, unknown>): Record<string, unknown> {
  const given = record(r.slots);
  if (!namedIn(given, "ask") || namedIn(given, id)) return r;
  const { home } = viewOf(id);
  const slot = [id, ...(Array.isArray(given[home]) ? given[home] : [])];
  const open = record(r.open);
  const room = open.agents;
  const opens = isRecord(room) && !room[home];
  return { ...r, slots: { ...given, [home]: slot }, ...(opens ? { open: { ...open, agents: { ...room, [home]: id } } } : {}) };
}

/** The slot that a layout's slots name a view in. */
function namedIn(given: Record<string, unknown>, id: ViewId): Slot | undefined {
  return slots.find((s) => Array.isArray(given[s]) && (given[s] as unknown[]).includes(id));
}

/** The layout as it starts, which Reset the layout brings back. */
export const defaults: Layout = readLayout(undefined);

/**
 * The value the window writes under "layout": the slots that hold views, the
 * open views of each place and the sizes.
 */
export function layoutSetting(l: Layout): object {
  return {
    slots: Object.fromEntries(slots.filter((s) => l.slots[s].length > 0).map((s) => [s, l.slots[s].map(viewInFile)])),
    open: Object.fromEntries(places.map((p) => [nameInFile[p], Object.fromEntries(slots.flatMap((s) => (l.open[p][s] ? [[s, viewInFile(l.open[p][s])]] : [])))])),
    size: l.size,
  };
}

/** The slot a view is in. */
export function slotOf(l: Layout, id: ViewId): Slot {
  return slots.find((s) => l.slots[s].includes(id)) ?? viewOf(id).home;
}

/** A view serves where the window is: a Project's views only while a Project is on the screen. */
export function serves(id: ViewId, project: boolean): boolean {
  return project || !viewOf(id).project;
}

/** The view a slot shows in a place, when it serves there. */
export function openIn(l: Layout, place: Place, slot: Slot, project: boolean): ViewId | null {
  const id = l.open[place][slot];
  return id && serves(id, project) ? id : null;
}

export function isOpen(l: Layout, place: Place, id: ViewId, project: boolean): boolean {
  return openIn(l, place, slotOf(l, id), project) === id;
}

/** Opens a view in its slot in a place, or folds it; without shown, the other way. Its slot's other view folds. */
export function toggle(l: Layout, place: Place, id: ViewId, shown?: boolean): Layout {
  const slot = slotOf(l, id);
  const now = l.open[place][slot] === id;
  const open = shown ?? !now;
  if (open === now) return l;
  return { ...l, open: { ...l.open, [place]: { ...l.open[place], [slot]: open ? id : null } } };
}

/**
 * Moves a view to a slot: before another view of it, or at its end. It opens
 * in the place where it moved (null for none); in the other places it stays
 * open where it was open, unless its new slot shows another view there.
 */
export function move(l: Layout, place: Place | null, id: ViewId, to: Slot, before: ViewId | null = null): Layout {
  const from = slotOf(l, id);
  const inSlots = { ...l.slots, [from]: l.slots[from].filter((x) => x !== id) };
  const list = inSlots[to].filter((x) => x !== id);
  const at = before === null ? -1 : list.indexOf(before);
  list.splice(at < 0 ? list.length : at, 0, id);
  inSlots[to] = list;
  if (from === to) return { ...l, slots: inSlots };
  const open = { ...l.open };
  for (const p of places) {
    const o = { ...l.open[p] };
    const was = o[from] === id;
    if (was) o[from] = null;
    if (p === place || (was && o[to] === null)) o[to] = id;
    open[p] = o;
  }
  return { ...l, slots: inSlots, open };
}

/** Changes sizes; each one stays within its limits. */
export function resize(l: Layout, size: Partial<Sizes>): Layout {
  return { ...l, size: readSizes({ ...l.size, ...size }) };
}

/** A size within its limits: a width or a height in whole px. */
export function clampSize(key: keyof Sizes, value: number): number {
  const { min, max } = limits[key];
  const v = Math.max(min, Math.min(max, value));
  return key.endsWith("Split") ? v : Math.round(v);
}

/** The open views of a place: the view each slot names, when it is in that slot; a view that a hand edit moved opens in its new slot. */
function readOpen(inSlots: Layout["slots"], given: Record<string, unknown>): Record<Slot, ViewId | null> {
  const open: Record<Slot, ViewId | null> = { leftTop: null, leftBottom: null, rightTop: null, rightBottom: null, bottom: null };
  const named = new Set<Slot>();
  for (const [slot, id] of Object.entries(given)) {
    if (isSlot(slot) && (id === null || (isView(id) && inSlots[slot].includes(id)))) {
      open[slot] = id;
      named.add(slot);
    }
  }
  for (const id of Object.values(given)) {
    if (!isView(id)) continue;
    const slot = slots.find((s) => inSlots[s].includes(id))!;
    if (!named.has(slot)) {
      open[slot] = id;
      named.add(slot);
    }
  }
  return open;
}

function readSizes(given: Record<string, unknown>): Sizes {
  const size = { ...startSize };
  for (const key of Object.keys(startSize) as (keyof Sizes)[]) {
    const v = given[key];
    if (typeof v === "number" && Number.isFinite(v)) size[key] = clampSize(key, v);
  }
  return size;
}

function noViews(): Layout["slots"] {
  return { leftTop: [], leftBottom: [], rightTop: [], rightBottom: [], bottom: [] };
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function record(v: unknown): Record<string, unknown> {
  return isRecord(v) ? v : {};
}
