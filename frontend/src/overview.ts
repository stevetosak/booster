/** The Overview: what was done, what is under way and what comes next, per Project, worked out from the core's reads of kalfa, the Agents tree and the feed. No DOM, no React. */

import type { AgentsTree, Overview, OverviewDeferred, OverviewPlan, OverviewProject, OverviewTask, Session, TreeNode } from "./core";
import { sessionState, strongest, tabTitle, type Group } from "./model";

/** How many days Done counts, today with them. */
export const doneDays = 14;
/** A folded row is short, so that every Project stands on one screen; an open one names at most eight done Tasks before it counts the rest. */
const shown = { done: 2, now: 3, doneOpen: 8 };
/** An open Task that no one touched for more days stands still. */
const stillAfter = 7;

/** A line of Done: a closed Task. */
export interface DoneTask {
  task: OverviewTask;
  name: string;
  /** The day it was closed, as dayOf names it. */
  day: string;
}

/** What a Project did in the last days. */
export interface Done {
  /** The last closed first. */
  tasks: DoneTask[];
  /** How many Tasks were closed on each day, today last. */
  perDay: number[];
  /** The names of the Plans that ended. */
  plans: string[];
}

/** The agent's mark on a Task; "none" for no agent that works or waits. */
export type TaskState = "waiting" | "working" | "background" | "none";

export interface OpenTask {
  task: OverviewTask;
  name: string;
  state: TaskState;
  /** No agent is on it, and no one touched it for more than a week. */
  still: boolean;
  /** The day it was last touched, as dayOf names it. */
  day: string;
  /** "waits for you", "now", "today 14:05", "8 Dec", "still since 1 Dec". */
  when: string;
  next: string;
}

/** A Plan by its short name; the tip has its title. */
export interface PlanName {
  path: string;
  name: string;
  title: string;
}

/** A thing under way: a Plan with its open Tasks, or one Task that is on no open Plan. */
export interface Entry {
  plan?: PlanName & { done: number; total: number };
  /** The last touched first. */
  tasks: OpenTask[];
  /** One of its Tasks moved in the last week. */
  moves: boolean;
  /** The Plan's next step, in short and whole. */
  next: string;
  tip: string;
}

/** One Project. */
export interface Row {
  project: OverviewProject;
  /** The Operator came from it. */
  current: boolean;
  /** The day one of its Tasks was last touched; "" for a Project with none. */
  last: string;
  done: Done;
  entries: Entry[];
  /** The Plans that no one began. */
  later: PlanName[];
  deferred: OverviewDeferred[];
  /** Reads that failed, pages that kalfa left out. */
  faults: string[];
}

export interface OverviewView {
  rows: Row[];
  /** The Projects with nothing done, open or planned. */
  quiet: string[];
  /** The deferred items of no one Project. */
  personal: { deferred: OverviewDeferred[]; faults: string[] };
  /** The names of the days of Done, today last. */
  days: string[];
  /** The most Tasks that a Project closed on one day: the scale of every Project's bars. */
  most: number;
  totals: { done: number; plans: number; tasks: number; later: number; deferred: number };
}

/**
 * The Overview: a row per Project with anything to show, in the rail's order
 * with the current one first. A query narrows every part to what it names.
 */
export function overviewOf(overview: Overview | null, groups: Group[], tree: AgentsTree | null, current: string, now = new Date(), query = ""): OverviewView {
  const q = query.trim().toLowerCase();
  const names = (...texts: (string | undefined)[]) => !q || texts.some((t) => t?.toLowerCase().includes(q));
  const agents = agentsOnTasks(tree, groups.flatMap((g) => g.sessions));
  const rows: Row[] = [];
  const quiet: string[] = [];
  for (const project of railOrder(overview?.projects ?? [], groups, current)) {
    const named = names(project.name);
    const has = (...texts: (string | undefined)[]) => named || names(...texts);
    const done = doneOf(project, has, now);
    const { entries, later } = aheadOf(project, has, agents, now);
    const deferred = project.deferred.filter((d) => has(d.summary));
    const faults = faultsOf(project);
    if (done.tasks.length + entries.length + later.length + deferred.length + (named ? faults.length : 0) === 0) {
      if (named) quiet.push(project.name);
      continue;
    }
    const touched = project.tasks.map((t) => (t.status === "closed" ? closedAt(t) : new Date(t.updated)));
    const last = touched.length > 0 ? dayOf(new Date(Math.max(...touched.map(Number))), now) : "";
    rows.push({ project, current: project.name === current, last, done, entries, later, deferred, faults });
  }
  const personal = { deferred: (overview?.personal.deferred ?? []).filter((d) => names("personal", d.summary)), faults: names("personal") ? faultsOf(overview?.personal) : [] };
  const sum = (of: (r: Row) => number) => rows.reduce((n, r) => n + of(r), 0);
  return {
    rows,
    quiet,
    personal,
    days: Array.from({ length: doneDays }, (_, i) => dayOf(daysBefore(now, doneDays - 1 - i), now)),
    most: Math.max(1, ...rows.flatMap((r) => r.done.perDay)),
    totals: {
      done: sum((r) => r.done.tasks.length),
      plans: sum((r) => r.entries.filter((e) => e.plan).length),
      tasks: sum((r) => r.entries.reduce((n, e) => n + e.tasks.length, 0)),
      later: sum((r) => r.later.length),
      deferred: sum((r) => r.deferred.length) + personal.deferred.length,
    },
  };
}

/** Nothing stands on the Overview. */
export const isEmpty = (v: OverviewView) => v.rows.length + v.quiet.length + v.personal.deferred.length + v.personal.faults.length === 0;

/** The Overview's Projects in the rail's order, the current one first. */
function railOrder(projects: OverviewProject[], groups: Group[], current: string): OverviewProject[] {
  const place = (p: OverviewProject) => {
    if (p.name === current) return -1;
    const i = groups.findIndex((g) => g.key === p.name);
    return i < 0 ? groups.length : i;
  };
  return [...projects].sort((a, b) => place(a) - place(b));
}

type Has = (...texts: (string | undefined)[]) => boolean;

/** What was closed in the days of Done. A Plan ended in them when one of its Tasks did, since kalfa keeps no day for a Plan. */
function doneOf(project: OverviewProject, has: Has, now: Date): Done {
  const finished = project.finished ?? [];
  const tasks = project.tasks
    .filter((t) => t.status === "closed" && daysAgo(closedAt(t), now) < doneDays)
    .filter((t) => has(t.id, taskName(t), t.goal, finished.find((p) => p.path === t.plan)?.title, ...(t.sectionTitles ?? [])))
    .sort((a, b) => Number(closedAt(b)) - Number(closedAt(a)));
  const perDay = Array.from({ length: doneDays }, () => 0);
  for (const t of tasks) perDay[doneDays - 1 - daysAgo(closedAt(t), now)]++;
  return {
    tasks: tasks.map((task) => ({ task, name: taskName(task), day: dayOf(closedAt(task), now) })),
    perDay,
    plans: finished.filter((p) => tasks.some((t) => t.plan === p.path)).map((p) => planName(p.title, project.name)),
  };
}

/** A Plan is under way when a Task is open on it or a step is done: "proposed" alone can stand on a Plan that is nearly finished. */
const isBegun = (plan: OverviewPlan, tasks: OverviewTask[]) => tasks.length > 0 || plan.status === "active" || plan.progress.done > 0;

/** What is under way, the last touched first, and the Plans not begun, as kalfa lists them. */
function aheadOf(project: OverviewProject, has: Has, agents: Agents, now: Date): { entries: Entry[]; later: PlanName[] } {
  const open = project.tasks.filter((t) => t.status === "open").sort((a, b) => Date.parse(b.updated) - Date.parse(a.updated));
  const found = (t: OverviewTask) => has(t.id, taskName(t), t.goal);
  const entryOf = (tasks: OverviewTask[], plan?: OverviewPlan): Entry => {
    const lines = tasks.map((t) => openTask(t, agents, now));
    return {
      ...(plan && { plan: { ...nameOf(plan, project), ...plan.progress } }),
      tasks: lines,
      moves: lines.some((t) => !t.still),
      next: plan ? nextOf(plan) : "",
      tip: plan?.next?.label ?? "",
    };
  };
  const entries: Entry[] = [];
  const later: PlanName[] = [];
  for (const plan of project.plans) {
    const tasks = open.filter((t) => t.plan === plan.path);
    if (!has(plan.title) && !tasks.some(found)) continue;
    if (isBegun(plan, tasks)) entries.push(entryOf(tasks, plan));
    else later.push(nameOf(plan, project));
  }
  const planned = new Set(project.plans.map((p) => p.path));
  for (const t of open.filter((t) => !planned.has(t.plan ?? "") && found(t))) entries.push(entryOf([t]));
  const touched = (e: Entry) => (e.tasks.length > 0 ? Date.parse(e.tasks[0].task.updated) : 0);
  return { entries: entries.sort((a, b) => touched(b) - touched(a)), later };
}

const nameOf = (plan: OverviewPlan, project: OverviewProject): PlanName => ({ path: plan.path, name: planName(plan.title, project.name), title: plan.title });

function nextOf({ progress, next }: OverviewPlan): string {
  return progress.total > 0 && progress.done === progress.total ? "Every step is done: close the Plan" : firstStep(next?.label);
}

function openTask(task: OverviewTask, agents: Agents, now: Date): OpenTask {
  const strong = strongest(agents.of.get(task.record) ?? []);
  const state = strong === "idle" ? "none" : strong;
  const touched = new Date(task.updated);
  const still = state === "none" && daysAgo(touched, now) > stillAfter;
  const day = dayOf(touched, now);
  const when = { waiting: "waits for you", working: "now", background: "in the background", none: still ? `still since ${day}` : day === "today" ? `today ${dayTime(task.updated, now)}` : day };
  return { task, name: taskName(task), state, still, day, when: when[state], next: firstStep(task.next) };
}

// ------------------------------------------------------------------ What is unfolded

/** The keys of what the Operator unfolded: a Project's row, and in it the rest of its done Tasks and its deferred items. */
export const rowKey = (project: string) => `row ${project}`;
export const doneKey = (project: string) => `done ${project}`;
/** Without a Project, the personal deferred items. */
export const deferredKey = (project = "") => `deferred ${project}`;

export function flipped(unfolded: ReadonlySet<string>, key: string): Set<string> {
  const next = new Set(unfolded);
  if (!next.delete(key)) next.add(key);
  return next;
}

/** Every row of the Overview is open. */
export const allOpen = (v: OverviewView, unfolded: ReadonlySet<string>) => v.rows.length > 0 && v.rows.every((r) => unfolded.has(rowKey(r.project.name)));

/** Every row open, or where they all are, everything folded. */
export function flippedAll(v: OverviewView, unfolded: ReadonlySet<string>): Set<string> {
  return allOpen(v, unfolded) ? new Set() : new Set([...unfolded, ...v.rows.map((r) => rowKey(r.project.name))]);
}

// ------------------------------------------------------------------ The lines of a row

/** A line of Now, with the step of Next that stands beside it. */
export interface Line {
  key: string;
  /** The Plan of a Plan's line; a Task's line has none. */
  plan?: Entry["plan"];
  /** The Task of a Task's line; of a shared line the first it names, whose mark, time and step the line has. */
  task?: OpenTask;
  /** What a line says that several Tasks with no Plan share, as "3 Tasks: Night mode, Print view, Slow search"; "" on every other line. */
  shared: string;
  /** The Plan of the line has a Task that moves. */
  moves: boolean;
  /** On a Plan's line, the strongest mark of its Tasks. */
  mark: TaskState;
  /** On the same line, the day one of its Tasks was last touched, where they all stand still. */
  still: string;
  /** The Tasks of a folded Plan's line or of a shared one, each with when it was last touched, for its tip. */
  tasks: string[];
  step: string;
  tip: string;
  /** It starts an entry. */
  first: boolean;
  /** The step is that of a Task under its Plan. */
  under: boolean;
}

const line = (key: string, more: Partial<Line>): Line => ({ key, shared: "", moves: false, mark: "none", still: "", tasks: [], step: "", tip: "", first: true, under: false, ...more });

/** A row's lines: folded, at most three; open, each Plan with its Tasks under it. */
export function linesOf(row: Row, open: boolean): Line[] {
  if (open) return row.entries.flatMap(openLines);
  const { plans, loose } = foldedParts(row);
  return [...plans.map(planLine), ...looseLines(loose)];
}

/** The states in the order that the Operator needs to see them. */
const byNeed: TaskState[] = ["waiting", "working", "background", "none"];

/** The strongest mark of some Tasks. */
const markOf = (tasks: OpenTask[]): TaskState => byNeed.find((s) => tasks.some((t) => t.state === s)) ?? "none";

/**
 * What a folded row names: the Plans first, those that wait for the Operator
 * before the others, then the Tasks with no Plan, which keep the last line, so
 * that however many Plans there are, work under way is not left out.
 */
function foldedParts(row: Row): { plans: Entry[]; hidden: Entry[]; loose: OpenTask[] } {
  const waits = (e: Entry) => markOf(e.tasks) === "waiting";
  const all = row.entries.filter((e) => e.plan);
  const plans = [...all.filter(waits), ...all.filter((e) => !waits(e))];
  const loose = row.entries.filter((e) => !e.plan).flatMap((e) => e.tasks);
  const room = shown.now - (loose.length > 0 ? 1 : 0);
  return { plans: plans.slice(0, room), hidden: plans.slice(room), loose };
}

const timed = (tasks: OpenTask[]) => tasks.map((t) => `${t.name}: ${t.when}`);

function planLine({ plan, tasks, moves, next, tip }: Entry): Line {
  const [first] = tasks;
  return line(plan!.path, {
    plan,
    moves,
    mark: markOf(tasks),
    still: first && !moves ? first.day : "",
    tasks: timed(tasks),
    step: next || (first?.next ?? ""),
    tip: next ? tip : first?.task.next,
  });
}

/** The one line of the Tasks with no Plan, if there are any: a single Task has it alone; of several, the one that waits or works stands first, so the cut never takes the name that the mark belongs to. */
function looseLines(loose: OpenTask[]): Line[] {
  const tasks = [...loose].sort((a, b) => byNeed.indexOf(a.state) - byNeed.indexOf(b.state));
  const [first] = tasks;
  if (!first) return [];
  if (tasks.length === 1) return [line(first.task.id, { task: first, step: first.next, tip: first.task.next })];
  return [
    line("tasks", {
      task: first,
      shared: `${tasks.length} Tasks: ${tasks.map((t) => t.name).join(", ")}`,
      tasks: timed(tasks),
      step: first.next,
      tip: `${first.name}: ${first.task.next}`,
    }),
  ];
}

function openLines({ plan, tasks, moves, next, tip }: Entry): Line[] {
  const lines = tasks.map((task, i) =>
    // A Task often names the step that its Plan names beside it.
    line(`${plan?.path ?? ""} ${task.task.id}`, { task, first: !plan && i === 0, under: !!plan, ...(isSameStep(task.next, next) ? {} : { step: task.next, tip: task.task.next }) }),
  );
  return plan ? [line(plan.path, { plan, moves, mark: markOf(tasks), step: next, tip }), ...lines] : lines;
}

const isSameStep = (a: string, b: string) => b !== "" && a.slice(0, 24) === b.slice(0, 24);

/** What a folded row leaves out of Now, as "2 more Plans under way", and whether one of those Plans waits for the Operator; null for nothing. */
export function hiddenPlans(row: Row): { text: string; waits: boolean } | null {
  const { hidden } = foldedParts(row);
  if (hidden.length === 0) return null;
  return { text: `${plural(hidden.length, "more Plan", "more Plans")} under way`, waits: markOf(hidden.flatMap((e) => e.tasks)) === "waiting" };
}

/** What Done names of a row, how many Tasks it leaves to a click, and what it names after it. */
export function doneLines(row: Row, open: boolean, all: boolean): { plans: string[]; tasks: DoneTask[]; more: number } {
  const plans = open ? row.done.plans : row.done.plans.slice(0, 1);
  const room = open ? shown.doneOpen : shown.done - plans.length;
  const { tasks } = row.done;
  return { plans, tasks: all ? tasks : tasks.slice(0, room), more: Math.max(0, tasks.length - room) };
}

/** The day of each done Task where it changes from the line before, else "". */
export function newDays(tasks: DoneTask[]): string[] {
  return tasks.map((t, i) => (t.day === tasks[i - 1]?.day ? "" : t.day));
}

// ------------------------------------------------------------------ The card of a Task

/** The Task whose card shows. */
export interface CardOf {
  project: string;
  /** The Task's record, since two Projects can have a Task of one name. */
  record: string;
}

export interface TaskCard {
  task: OverviewTask;
  name: string;
  /** When it was closed or last touched, and its Plan. */
  about: string;
  /** The way to the work; none for a closed Task. */
  ways?: {
    /** Where its agents are: its own sessions, the one that needs the Operator first. */
    sessions: Session[];
    /** Without one, those that sit in its checkout and have no Task: an Agent's main session, or one that the tree does not name yet. */
    nearby: Session[];
    /** Where a new session for it starts. */
    dir: string;
  };
}

/** What the Task's card says; null once the Overview has the Task no more. */
export function cardOf(overview: Overview | null, at: CardOf, tree: AgentsTree | null, live: Session[], now = new Date()): TaskCard | null {
  const project = overview?.projects.find((p) => p.name === at.project);
  const task = project?.tasks.find((t) => t.record === at.record);
  if (!project || !task) return null;
  const plan = [...project.plans, ...(project.finished ?? [])].find((p) => p.path === task.plan)?.title;
  const day = (verb: string, t: Date) => [`${verb} ${dayOf(t, now)}`, plan].filter(Boolean).join(", ");
  const card = { task, name: taskName(task) };
  if (task.status === "closed") return { ...card, about: day("closed", closedAt(task)) };
  const agents = agentsOnTasks(tree, live);
  const sessions = inNeed(agents.of.get(task.record) ?? []);
  const nearby = sessions.length > 0 ? [] : inNeed(live.filter((s) => task.sessions?.includes(s.id) && !agents.busy.has(s.id)));
  return { ...card, about: day("last touched", new Date(task.updated)), ways: { sessions, nearby, dir: task.worktree ?? project.dir } };
}

/** What a way to a session says: its title, and that it waits. */
export const wayText = (s: Session) => `${tabTitle(s)}${sessionState(s) === "waiting" ? ", waits for you" : ""}`;

const order = ["waiting", "working", "background", "starting", "idle"];

/** The session that needs the Operator first. */
function inNeed(sessions: Session[]): Session[] {
  const rank = (s: Session) => (order.includes(sessionState(s)) ? order.indexOf(sessionState(s)) : order.length);
  return [...sessions].sort((a, b) => rank(a) - rank(b));
}

interface Agents {
  /** The live sessions of each Task, by its record. */
  of: Map<string, Session[]>;
  /** The sessions that have a Task. */
  busy: Set<string>;
}

/**
 * Which session works on which Task, as the Agents tree says it: one Task for
 * a session, also where several Tasks share a branch. The tree may be older
 * than the feed, so a session that ended meanwhile is left out.
 */
function agentsOnTasks(tree: AgentsTree | null, live: Session[]): Agents {
  const byId = new Map(live.map((s) => [s.id, s]));
  const agents: Agents = { of: new Map(), busy: new Set() };
  const take = (nodes: TreeNode[]) => {
    for (const { id, task, started } of nodes) {
      const s = byId.get(id);
      if (s && task) {
        agents.busy.add(id);
        agents.of.set(task.record, [...(agents.of.get(task.record) ?? []), s]);
      }
      take(started);
    }
  };
  for (const a of tree?.agents ?? []) take([...a.workers, ...(a.orchestrators ?? []), ...a.threads.flatMap((t) => t.workers), ...a.yours]);
  take(tree?.folders ?? []);
  return agents;
}

// ------------------------------------------------------------------ Names

/** The text up to the first of the marks that has enough before it to say something. */
function upTo(text: string, marks: string[], least = 12): string {
  const at = marks.map((m) => text.indexOf(m)).filter((i) => i >= least);
  return at.length > 0 ? text.slice(0, Math.min(...at)) : text;
}

const upper = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** A Plan's name: its title up to the colon, or what follows when that is only the Project's name. */
export function planName(title: string, project: string): string {
  const at = title.indexOf(": ");
  if (at < 0) return title;
  return title.slice(0, at).toLowerCase() === project.toLowerCase() ? upper(title.slice(at + 2)) : title.slice(0, at);
}

/** An id that is only a branch's name says nothing. */
const trunk = /^(main|master|trunk)$/;
const plainKinds = /^(feat|fix|chore)-/;
/** A kind that makes another Task of the same work: "Worker start, proof" beside "Worker start". */
const asideKinds = /^(docs|design|test|spike|proof|refactor)-(.+)$/;
const acronyms = /\b(ui|ux|ci|cd|api|seo|dns|cli|pr|ssh|css)\b/gi;

/** A Task's name from its id, since a goal is often a whole prompt; for an id that says nothing, the first words of the goal. */
export function taskName(task: Pick<OverviewTask, "id" | "goal">): string {
  if (trunk.test(task.id)) return upTo(task.goal, [": ", ", ", "; ", ". ", " ("]);
  return upper(
    task.id
      .replace(plainKinds, "")
      .replace(asideKinds, "$2, $1")
      .replace(/-/g, " ")
      .replace(acronyms, (a) => a.toUpperCase()),
  );
}

/** The first step of a next line. What it waits for stands after a colon, so there the colon does not end it. */
export function firstStep(text = ""): string {
  return upTo(text, ["; ", ...(/^waits for/i.test(text) ? [] : [": "]), ". ", " ("]).replace(/[.:;]$/, "");
}

/** The title of a Task's last closed Section: what was done last. */
export function lastSection(task: Pick<OverviewTask, "sectionTitles">): string {
  const titles = task.sectionTitles ?? [];
  return titles[titles.length - 1] ?? "";
}

export function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** Things in a sentence: "a, b and c". */
export const listed = (things: readonly string[]) => (things.length > 1 ? `${things.slice(0, -1).join(", ")} and ${things[things.length - 1]}` : (things[0] ?? ""));

function faultsOf(reading: { errors: string[]; problems: string[] } | undefined): string[] {
  return reading ? [...reading.errors, ...reading.problems] : [];
}

/** The foot line of the Projects with nothing to show: "Nothing done, open or planned in a, b and c." */
export function quietText(names: string[]): string {
  if (names.length === 0) return "";
  return `Nothing done, open or planned in ${listed(names)}.`;
}

// ------------------------------------------------------------------ Days and times

export const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** The midnight that began the day n days before a time. */
const daysBefore = (t: Date, n: number) => new Date(t.getFullYear(), t.getMonth(), t.getDate() - n);

/** How many midnights lie between a time and now; a clock that runs ahead gives 0. */
function daysAgo(t: Date, now: Date): number {
  return Math.max(0, Math.round((daysBefore(now, 0).getTime() - daysBefore(t, 0).getTime()) / 86_400_000)); // a day may have 23 or 25 hours
}

/**
 * When a Task was closed: the moment where its record has it, else the day
 * that the record names, at the moment it was last written when that was the
 * same day.
 */
function closedAt(t: OverviewTask): Date {
  if (t.closedAt) return new Date(t.closedAt);
  const written = new Date(t.updated);
  const [y, m, d] = (t.closed ?? "").split("-").map(Number);
  const day = new Date(y, m - 1, d);
  return Number.isNaN(day.getTime()) || daysBefore(written, 0).getTime() === day.getTime() ? written : day;
}

/** A day as the Overview names it: "today", "yesterday", "23 Nov", or "23 Nov 2025" in another year. */
export function dayOf(t: Date, now: Date): string {
  if (Number.isNaN(t.getTime())) return "";
  const ago = daysAgo(t, now);
  if (ago < 2) return ago === 0 ? "today" : "yesterday";
  const day = `${t.getDate()} ${months[t.getMonth()]}`;
  return t.getFullYear() === now.getFullYear() ? day : `${day} ${t.getFullYear()}`;
}

/** A time in short: "18:20" today, "yesterday 20:24", and before that the day. */
export function dayTime(iso: string, now = new Date()): string {
  const t = new Date(iso);
  const day = dayOf(t, now);
  return day === "today" ? timeOf(t) : day === "yesterday" ? `yesterday ${timeOf(t)}` : day;
}

/** How long ago a time was, as short as it can be said: "now", "12 min", "3 h", "yesterday", "12 Dec"; with onlyDay never in minutes or hours. */
export function ageText(iso: string, now: Date, onlyDay = false): string {
  const at = new Date(iso);
  const day = dayOf(at, now);
  if (day !== "today" || onlyDay) return day;
  const minutes = Math.max(0, Math.floor((now.getTime() - at.getTime()) / 60_000));
  return minutes < 1 ? "now" : minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h`;
}

/** A day with its time: "today 18:20", "2 Dec 16:31". */
export function dayAndTime(iso: string, now: Date): string {
  const t = new Date(iso);
  return `${dayOf(t, now)} ${timeOf(t)}`;
}

function timeOf(t: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(t.getHours())}:${pad(t.getMinutes())}`;
}

/** How long ago the oldest part of the Overview was read from kalfa: "12 s ago", "3 min ago". */
export function readAgo(overview: Overview, now = new Date()): string {
  const times = [...overview.projects, overview.personal].map((r) => Date.parse(r.readAt)).filter((t) => !Number.isNaN(t));
  if (times.length === 0) return "";
  const s = Math.max(0, Math.round((now.getTime() - Math.min(...times)) / 1000));
  if (s < 60) return `${s} s ago`;
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  return `${Math.floor(s / 3600)} h ago`;
}
