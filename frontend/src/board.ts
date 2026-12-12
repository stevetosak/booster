/** What the Board shows, worked out from kalfa's Board and the feed. No DOM, no React. */

import type { Board, BoardDeferred, BoardPlan, BoardProject, BoardTask, Session } from "./core";
import { shortDir, strongest, tabTitle, type Group, type GroupState } from "./model";

/** How many lines a Project's block shows before it folds the rest. */
export const linesShown = 5;

/** A tile of Now: a session whose agent works or waits. */
export interface Tile {
  session: Session;
  state: "waiting" | "working";
  /** Its Project, or its folder for a session in Folders. */
  place: string;
  /** Its Task's goal, else its tab's text. */
  title: string;
  /** What it asks, or what its Task did last; "" for neither. */
  line: string;
}

/** One line of a Project's block: a Plan with one of its Tasks, a Plan with no Task, or a Task with no open Plan. */
export interface Line {
  key: string;
  plan?: BoardPlan;
  /** The first line of its Plan, which carries the Plan's title and meter. */
  first: boolean;
  task?: BoardTask;
}

/** A Project with open work. */
export interface Block {
  project: BoardProject;
  /** The Project the Operator came from. */
  current: boolean;
  /** The lines shown while the block is folded. */
  lines: Line[];
  /** Every line, for the block unfolded. */
  all: Line[];
  /** What the fold hides, in words; "" when it hides nothing. */
  more: string;
  /** Reads that failed, pages that kalfa left out. */
  faults: string[];
}

/** The foot of the Board: the Projects with nothing open, and the personal deferred items. */
export interface Rest {
  deferred: { project: string; items: BoardDeferred[] }[];
  quiet: string[];
  personal: BoardDeferred[];
  faults: string[];
}

export interface BoardView {
  tiles: Tile[];
  blocks: Block[];
  rest: Rest;
}

/**
 * The Board: Now, the Projects with open work in the rail's order with the
 * current one first, and the rest at the foot. A query narrows every part to
 * what names it, and unfolds what it finds.
 */
export function boardView(board: Board | null, groups: Group[], current: string, home: string, query = ""): BoardView {
  const q = query.trim().toLowerCase();
  const has = (...texts: (string | undefined)[]) => !q || texts.some((t) => t?.toLowerCase().includes(q));
  const tiles = nowTiles(groups, board, home).filter((t) => has(t.place, t.title, t.line));
  const rest: Rest = { deferred: [], quiet: [], personal: q ? [] : (board?.personal.deferred ?? []), faults: q ? [] : faultsOf(board?.personal) };
  const blocks: Block[] = [];
  for (const project of railOrder(board?.projects ?? [], groups, current)) {
    const faults = faultsOf(project);
    const all = linesOf(project);
    if (all.length === 0 && faults.length === 0) {
      if (!has(project.name)) continue;
      if (project.deferred.length > 0) rest.deferred.push({ project: project.name, items: project.deferred });
      else rest.quiet.push(project.name);
      continue;
    }
    const found = has(project.name) ? all : all.filter((l) => has(l.plan?.title, l.task?.goal, l.task?.id));
    if (q && found.length === 0 && !has(project.name)) continue;
    const lines = q ? found : folded(all);
    blocks.push({ project, current: project.name === current, lines, all: found, more: moreText(found, lines), faults });
  }
  return { tiles, blocks, rest };
}

/** The sessions that work or wait: the waiting ones first, the longest wait first, then the working ones in the rail's order. */
export function nowTiles(groups: Group[], board: Board | null, home: string): Tile[] {
  const live = groups.flatMap((g) => g.sessions);
  const waiting = live.filter((s) => s.status?.state === "waiting").sort((a, b) => Date.parse(a.status!.since) - Date.parse(b.status!.since));
  const working = live.filter((s) => s.status?.state === "working");
  const tasks = board?.projects.flatMap((p) => p.tasks).filter((t) => t.status === "open") ?? [];
  return [...waiting, ...working].map((s) => {
    const task = tasks.find((t) => t.sessions?.includes(s.id));
    const state = s.status!.state as Tile["state"];
    const last = task && lastSection(task);
    const detail = s.status?.detail;
    const line = state === "waiting" ? `Waits for you${detail ? `: ${detail}` : ""}` : last ? `Last: ${last}` : "";
    return { session: s, state, place: s.project ?? shortDir(s.dir, home), title: task?.goal ?? tabTitle(s), line };
  });
}

/** The Board's Projects in the rail's order, the current one first. */
function railOrder(projects: BoardProject[], groups: Group[], current: string): BoardProject[] {
  const place = (p: BoardProject) => {
    if (p.name === current) return -1;
    const i = groups.findIndex((g) => g.key === p.name);
    return i < 0 ? groups.length : i;
  };
  return [...projects].sort((a, b) => place(a) - place(b));
}

type Entry = { lines: Line[]; updated: number; kind: "task" | "active" | "proposed" };

/**
 * A Project's lines: each open Plan with its open Tasks, the last worked on
 * first, and each Task with no open Plan. The Plans with a Task come first,
 * by when a Task was last worked on, then the active Plans with no Task,
 * then the proposed ones.
 */
export function linesOf(project: BoardProject): Line[] {
  const open = project.tasks.filter((t) => t.status === "open").sort((a, b) => Date.parse(b.updated) - Date.parse(a.updated));
  const paths = new Set(project.plans.map((p) => p.path));
  const entries: Entry[] = project.plans.map((plan) => {
    const tasks = open.filter((t) => t.plan === plan.path);
    if (tasks.length === 0) return { lines: [{ key: plan.path, plan, first: true }], updated: 0, kind: plan.status === "proposed" ? "proposed" : "active" };
    return { lines: tasks.map((task, i) => ({ key: `${plan.path}/${task.id}`, plan, first: i === 0, task })), updated: Date.parse(tasks[0].updated), kind: "task" };
  });
  for (const task of open.filter((t) => !t.plan || !paths.has(t.plan))) {
    entries.push({ lines: [{ key: task.id, first: true, task }], updated: Date.parse(task.updated), kind: "task" });
  }
  const rank = { task: 0, active: 1, proposed: 2 };
  // A stable sort keeps kalfa's order of the Plans with no Task.
  entries.sort((a, b) => rank[a.kind] - rank[b.kind] || (a.kind === "task" ? b.updated - a.updated : 0));
  return entries.flatMap((e) => e.lines);
}

const proposedOnly = (l: Line) => !l.task && l.plan?.status === "proposed";

/** The lines a folded block shows: the proposed Plans with no Task fold unless they are all, and at most five lines show. */
function folded(all: Line[]): Line[] {
  const shown = all.every(proposedOnly) ? all : all.filter((l) => !proposedOnly(l));
  return shown.slice(0, linesShown);
}

/** "5 more: 1 Task, 2 active Plans with no Task, 2 proposed". */
function moreText(all: Line[], shown: Line[]): string {
  const hidden = all.filter((l) => !shown.includes(l));
  if (hidden.length === 0) return "";
  const tasks = hidden.filter((l) => l.task).length;
  const proposed = hidden.filter(proposedOnly).length;
  const active = hidden.length - tasks - proposed;
  const parts = [
    tasks && plural(tasks, "Task", "Tasks"),
    active && `${plural(active, "active Plan", "active Plans")} with no Task`,
    proposed && `${proposed} proposed`,
  ].filter(Boolean);
  return `${hidden.length} more: ${parts.join(", ")}`;
}

export function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

function faultsOf(reading: { errors: string[]; problems: string[] } | undefined): string[] {
  return reading ? [...reading.errors, ...reading.problems] : [];
}

const order = ["waiting", "working", "starting", "idle"];

/**
 * The live sessions of a Task, the one that needs the Operator first. The
 * Board may be a minute old, so a session that ended meanwhile is left out.
 */
export function sessionsOf(task: BoardTask, live: Session[]): Session[] {
  const rank = (s: Session) => (s.status ? order.indexOf(s.status.state) : order.length);
  return live.filter((s) => task.sessions?.includes(s.id)).sort((a, b) => rank(a) - rank(b));
}

/** The title of a Task's last closed Section: what was done last. */
export function lastSection(task: BoardTask): string {
  const titles = task.sectionTitles ?? [];
  return titles[titles.length - 1] ?? "";
}

/** A Task's state: the strongest of its live sessions'. */
export function taskState(task: BoardTask, live: Session[]): GroupState {
  return strongest(sessionsOf(task, live));
}

/** When a Task was last worked on: "now" while one of its agents works or waits. */
export function whenOf(task: BoardTask, live: Session[], now = new Date()): string {
  const state = taskState(task, live);
  return state === "working" || state === "waiting" ? "now" : dayTime(task.updated, now);
}

export const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** A time as the Board names it: "18:20" today, "yesterday 20:24", "23 Nov", or "23 Nov 2025" in another year. */
export function dayTime(iso: string, now = new Date()): string {
  const t = new Date(iso);
  if (Number.isNaN(t.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  const time = `${pad(t.getHours())}:${pad(t.getMinutes())}`;
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (t.toDateString() === now.toDateString()) return time;
  if (t.toDateString() === yesterday.toDateString()) return `yesterday ${time}`;
  const day = `${t.getDate()} ${months[t.getMonth()]}`;
  return t.getFullYear() === now.getFullYear() ? day : `${day} ${t.getFullYear()}`;
}

/** How long ago the oldest part of the Board was read from kalfa: "12 s ago", "3 min ago". */
export function readAgo(board: Board, now = new Date()): string {
  const times = [...board.projects, board.personal, board.agents].map((r) => Date.parse(r.readAt)).filter((t) => !Number.isNaN(t));
  if (times.length === 0) return "";
  const s = Math.max(0, Math.round((now.getTime() - Math.min(...times)) / 1000));
  if (s < 60) return `${s} s ago`;
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  return `${Math.floor(s / 3600)} h ago`;
}

/** The foot line's sentence of the Projects with nothing open: "Nothing open in a, b and c." */
export function quietText(names: string[]): string {
  if (names.length === 0) return "";
  const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  return `Nothing open in ${list}.`;
}
