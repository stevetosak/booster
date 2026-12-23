/** The Activity feed: what waits for the Operator, from the feed, over what an Agent's sessions did, from the core's tree. No DOM, no React. */

import { months } from "./overview";
import type { ActivityActor, ActivityEvent, AgentRole, AgentsTree, Session, ThreadEvent } from "./core";
import { kindNames, questionIn, sessionState, shownOf, tabTitle } from "./model";
import { isHeld, toolText } from "./tree";

/** What the chips narrow the feed to. A start shows only under all. */
export const filters = [
  { id: "all", label: "All" },
  { id: "waiting", label: "Waits for you" },
  { id: "section", label: "Sections" },
  { id: "task", label: "Tasks" },
  { id: "thread", label: "Threads" },
] as const;
export type Filter = (typeof filters)[number]["id"];

/** One line: who did it, the words, then what it is about, as a name or as code. */
export interface Line {
  key: string;
  kind: "waiting" | ActivityEvent["kind"];
  /** "14:05"; "" when no one knows the time. */
  time: string;
  who: string;
  words: string;
  what?: string;
  code?: string;
  /** The rest, for the tip. */
  more?: string;
  /** The live session that a click opens. */
  session?: string;
}

/** The lines of one day, the newest first. */
export interface Day {
  name: string;
  lines: Line[];
}

export interface Activity {
  waiting: Line[];
  days: Day[];
}

/**
 * An Agent's activity, or with no name that of a Project that no Agent owns, or of Folders.
 * members are the sessions whose questions stand on top; with no tree yet they
 * are all there is.
 */
export function activityOf(tree: AgentsTree | null, agent: string | undefined, members: readonly Session[], live: readonly Session[], home: string, now: Date, project?: string): Activity {
  const byId = new Map(live.map((s) => [s.id, s]));
  const own = tree?.agents.find((a) => a.name === agent);
  const questions = members.filter((s) => sessionState(s) === "waiting").map((s) => questionOf(agent, s, home, now));
  // The tree has a thread under its receiver only; what waits for its release concerns both.
  const held = (tree?.agents ?? [])
    .flatMap((a) => a.threads)
    .filter((t) => own && isHeld(t) && (t.to === own.name || t.from.agent === own.name))
    .map((t): Line => {
      const on = t.session && byId.has(t.session) ? t.session : own?.main;
      return {
        key: `held ${t.id}`, kind: "waiting", time: clockOf(t.last.at, now), who: t.from.agent, words: `waits for your release to ask ${t.to}:`, what: t.summary,
        more: t.release, session: on,
      };
    });
  const events = (agent === undefined ? tree?.activity.filter((e) => e.project === project) : own?.activity) ?? [];
  const days: Day[] = [];
  for (const [i, e] of events.entries()) {
    const name = dayName(e, now);
    if (days[days.length - 1]?.name !== name) days.push({ name, lines: [] });
    days[days.length - 1].lines.push(lineOf(agent, e, i, byId));
  }
  return { waiting: [...questions, ...held], days };
}

/** The feed narrowed to one kind. */
export function narrowed(a: Activity, filter: Filter): Activity {
  if (filter === "all") return a;
  if (filter === "waiting") return { waiting: a.waiting, days: [] };
  return { waiting: [], days: a.days.map((d) => ({ ...d, lines: d.lines.filter((l) => l.kind === filter) })).filter((d) => d.lines.length > 0) };
}

/** What the core says of a session that waits before its agent reported once: for a folder to trust, or a sign-in. */
const notStarted = "start";

/** What an agent asks: the words, then what they are about, as a text or as code. */
export type Question = Pick<Line, "words" | "what" | "code">;

/** What an agent asks, as it reported it: its question, the one in its last text, or the tool that it wants a yes for. */
export function askedIn(s: Session, home: string): Question {
  const status = shownOf(s)!;
  const asks = questionIn(s);
  if (asks) return { words: "asks:", what: asks };
  // The tool it asks about is the one that the state names. Its report runs
  // in the background, so the question can be here before it.
  const asked = s.tool && status.detail === s.tool.name ? s.tool : undefined;
  const tool = asked && toolText(asked, s.worktree ?? s.dir, home);
  if (status.detail === "AskUserQuestion") return { words: tool?.text ? "asks:" : "asks you a question", what: tool?.text };
  if (tool) return { words: asked.name === "Bash" ? "asks to run" : `asks to use ${tool.words}`, what: tool.text, code: tool.code };
  if (status.detail === notStarted) return { words: "waits for you at its start" };
  return status.detail ? { words: "waits for you:", what: status.detail } : { words: "waits for you" };
}

function questionOf(agent: string | undefined, s: Session, home: string, now: Date): Line {
  return { key: `waits ${s.id}`, kind: "waiting", time: clockOf(shownOf(s)!.since, now), who: whoOf(agent, undefined, s), session: s.id, ...askedIn(s, home) };
}

/**
 * A session in the feed of an Agent: one of another Agent by that Agent, else
 * by its role, where the Agent has one of it, else by its name; an orchestrator
 * by both, since the Agent may have several. With no Agent a role says nothing,
 * so each goes by its name.
 */
function whoOf(agent: string | undefined, actor: ActivityActor | undefined, live: Session | undefined): string {
  if (agent === undefined) return nameOf(actor, live);
  const of = live?.kalfaAgent ?? actor?.agent;
  if (of && of !== agent) return of;
  const role = live?.kalfaRole ?? actor?.role;
  if (role === "orchestrator") return `${role} ${nameOf(actor, live)}`;
  return role === "main" || role === "request" ? role : nameOf(actor, live);
}

function nameOf(actor: ActivityActor | undefined, live: Session | undefined): string {
  if (live) return tabTitle(live);
  return actor?.name || (actor?.kind ? kindNames[actor.kind] : "a session");
}

function lineOf(agent: string | undefined, e: ActivityEvent, i: number, live: Map<string, Session>): Line {
  const session = e.session && live.get(e.session.id);
  const line = { key: `${i} ${e.kind}`, kind: e.kind, time: e.at ? clockText(new Date(e.at)) : "", session: session?.id };
  switch (e.kind) {
    case "start":
      return { ...line, ...startOf(agent, e, session, live) };
    case "section":
      return { ...line, who: whoOf(agent, e.session, session), words: "closed the Section", what: e.section, more: e.task && `Task: ${e.task}` };
    case "task":
      return { ...line, who: whoOf(agent, e.session, session), words: "closed its Task:", what: e.task };
    case "thread":
      return { ...line, ...moveOf(e.thread!) };
  }
}

const startedAs: Record<AgentRole, string> = { main: "a main session", orchestrator: "an orchestrator", request: "a request session", worker: "a worker" };

/** A start, by the session that started it; one started from a shell is the Operator's. */
function startOf(agent: string | undefined, e: ActivityEvent, session: Session | undefined, live: Map<string, Session>): Pick<Line, "who" | "words" | "what"> {
  const role = session?.kalfaRole ?? e.session?.role;
  const what = nameOf(e.session, session);
  const place = e.place ? ` in ${e.place}` : "";
  if (role === "main") return { who: agent === undefined ? "a main session" : "main", words: `started${place}:`, what };
  const words = `started ${role ? startedAs[role] : "a session"}${place}:`;
  const by = e.by && live.get(e.by.id);
  if (e.by && (by?.kind ?? e.by.kind) !== "shell") return { who: whoOf(agent, e.by, by), words, what };
  return { who: role ? "kalfa" : "you", words, what };
}

/** What a move of a thread says; kalfa may have a verb that is not here. */
const verbs: Record<string, (t: ThreadEvent) => string> = {
  request: (t) => `asked ${t.to}:`,
  take: (t) => `took the request of ${t.from}:`,
  ask: (t) => `asked ${t.from} back:`,
  reply: () => "replied:",
  note: () => "wrote a note:",
  answer: (t) => `answered ${t.from}:`,
  release: () => "released the request:",
  done: () => "closed the request:",
  drop: () => "dropped the request:",
};

function moveOf(t: ThreadEvent): Pick<Line, "who" | "words" | "what" | "more"> {
  return { who: t.by === "operator" ? "you" : t.by, words: verbs[t.verb]?.(t) ?? `${t.verb}:`, what: t.summary, more: `${t.from} → ${t.to}` };
}

const pad = (n: number) => String(n).padStart(2, "0");
const clockText = (t: Date) => `${pad(t.getHours())}:${pad(t.getMinutes())}`;
const dayText = (t: Date) => `${t.getDate()} ${months[t.getMonth()]}`;

/** A moment in a few characters: the time today, else the day. */
export function clockOf(iso: string, now: Date): string {
  const t = new Date(iso);
  if (Number.isNaN(t.getTime())) return "";
  return t.toDateString() === now.toDateString() ? clockText(t) : dayText(t);
}

/** The day that an event is under: "Today", "Yesterday", "10 Dec", or that no one knows it. */
function dayName(e: ActivityEvent, now: Date): string {
  const t = e.at ? new Date(e.at) : e.day ? new Date(`${e.day}T00:00`) : null;
  return !t || Number.isNaN(t.getTime()) ? "Day not known" : dayOf(t, now);
}

/** A day by its name: "Today", "Yesterday", "10 Dec", and of another year "10 Dec 2025". */
export function dayOf(t: Date, now: Date): string {
  if (t.toDateString() === now.toDateString()) return "Today";
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (t.toDateString() === yesterday.toDateString()) return "Yesterday";
  return t.getFullYear() === now.getFullYear() ? dayText(t) : `${dayText(t)} ${t.getFullYear()}`;
}
