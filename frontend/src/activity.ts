/** The Activity feed: what waits for the Operator, from the feed, over what an Agent's sessions did, from the core's tree. No DOM, no React. */

import { months } from "./overview";
import type { ActivityActor, ActivityEvent, AgentRole, AgentsTree, Session, ThreadEvent } from "./core";
import { kindNames, questionIn, sessionState, shownOf, tabTitle } from "./model";
import { isHeld, toolText } from "./tree";

/** What the feed can be narrowed to. A start shows only under all. */
export const filters = [
  { id: "all", label: "All" },
  { id: "waiting", label: "Waits for you" },
  { id: "section", label: "Sections" },
  { id: "task", label: "Tasks" },
  { id: "thread", label: "Threads" },
] as const;
export type Filter = (typeof filters)[number]["id"];

/** The sign of an event: a start has another one for an orchestrator, and a thread's move for what the Agent did itself. */
export type Sign = "start" | "lead" | "section" | "task" | "sent" | "got";

/** One line: what happened, then who did it. */
export interface Line {
  /** The same as long as the event is in the feed. */
  key: string;
  kind: "waiting" | ActivityEvent["kind"];
  /** None for what waits: that has the mark of its state. */
  sign?: Sign;
  /** "14:05"; "" when no one knows the time. */
  time: string;
  title: string;
  /** Who did it, or what the one that waits asks; "" when no one knows. */
  by: string;
  code?: string;
  /** All of it as a sentence, since the line ends where its place does. */
  tip: string;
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
      const by = `waits for your release to ask ${t.to}: ${t.summary}`;
      return {
        key: `held ${t.id}`, kind: "waiting", time: clockOf(t.last.at, now), title: t.from.agent, by, tip: tipOf(`${t.from.agent} ${by}`, t.release),
        session: t.session && byId.has(t.session) ? t.session : own?.main,
      };
    });
  const events = (agent === undefined ? tree?.activity.filter((e) => e.project === project) : own?.activity) ?? [];
  const days: Day[] = [];
  const keys = new Map<string, number>();
  for (const e of events) {
    const name = dayName(e, now);
    if (days[days.length - 1]?.name !== name) days.push({ name, lines: [] });
    const key = keyOf(e);
    keys.set(key, (keys.get(key) ?? 0) + 1);
    days[days.length - 1].lines.push({ key: `${key} ${keys.get(key)}`, kind: e.kind, time: e.at ? clockText(new Date(e.at)) : "", ...lineOf(agent, e, byId) });
  }
  return { waiting: [...questions, ...held], days };
}

/** What tells one event from the others; two that are alike in all of it are counted. */
const keyOf = (e: ActivityEvent): string => [e.kind, e.at ?? e.day, e.session?.id, e.section ?? e.task ?? (e.thread && `${e.thread.id} ${e.thread.verb}`)].join(" ");

const tipOf = (...lines: (string | false | undefined)[]): string => lines.filter(Boolean).join("\n");

/** The feed narrowed to one kind. */
export function narrowed(a: Activity, filter: Filter): Activity {
  if (filter === "all") return a;
  if (filter === "waiting") return { waiting: a.waiting, days: [] };
  return { waiting: [], days: a.days.map((d) => ({ ...d, lines: d.lines.filter((l) => l.kind === filter) })).filter((d) => d.lines.length > 0) };
}

/** What the core says of a session that waits before its agent reported once: for a folder to trust, or a sign-in. */
const notStarted = "start";

/** What an agent asks: the words, then what they are about, as a text or as code. */
export interface Question {
  words: string;
  what?: string;
  code?: string;
}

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
  const { words, what, code } = askedIn(s, home);
  const said = [words, what].filter(Boolean).join(" ");
  return {
    key: `waits ${s.id}`, kind: "waiting", time: clockOf(shownOf(s)!.since, now), title: byOf(agent, undefined, s), by: words === "asks:" && what ? what : said, code,
    tip: [whoOf(agent, undefined, s), said, code].filter(Boolean).join(" "), session: s.id,
  };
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

/** The same in a line, which has less room than its tip: an orchestrator by its name alone, and nobody where none is known. */
function byOf(agent: string | undefined, actor: ActivityActor | undefined, live: Session | undefined): string {
  if (!actor && !live) return "";
  return (live?.kalfaRole ?? actor?.role) === "orchestrator" ? nameOf(actor, live) : whoOf(agent, actor, live);
}

/** What a line says of an event, beside when it was. */
type Said = Pick<Line, "sign" | "title" | "by" | "tip" | "session">;

function lineOf(agent: string | undefined, e: ActivityEvent, live: Map<string, Session>): Said {
  const session = e.session && live.get(e.session.id);
  const own = { by: byOf(agent, e.session, session), session: session?.id };
  const gone = !session && "Its session ended";
  switch (e.kind) {
    case "start":
      return { ...own, ...startOf(agent, e, session, live, gone) };
    case "section":
      return { ...own, sign: "section", title: e.section ?? "", tip: tipOf(`${whoOf(agent, e.session, session)} closed the Section ${e.section}`, e.task && `Task: ${e.task}`, gone) };
    case "task":
      return { ...own, sign: "task", title: e.task ?? "", tip: tipOf(`${whoOf(agent, e.session, session)} closed its Task: ${e.task}`, gone) };
    case "thread":
      return { ...own, ...moveOf(agent, e.thread!, gone) };
  }
}

const roles: Record<AgentRole, string> = { main: "main session", orchestrator: "orchestrator", request: "request session", worker: "worker" };
const oneOf = (what: string) => `${/^[aeiou]/.test(what) ? "an" : "a"} ${what}`;

/** A start, by the session that started it; one started from a shell is the Operator's. */
function startOf(agent: string | undefined, e: ActivityEvent, session: Session | undefined, live: Map<string, Session>, gone: string | false): Omit<Said, "session"> {
  const role = session?.kalfaRole ?? e.session?.role;
  const title = nameOf(e.session, session);
  const place = e.place ? ` in ${e.place}` : "";
  if (role === "main") return { sign: "start", title, by: roles.main, tip: tipOf(`${agent === undefined ? "a main session" : "main"} started${place}: ${title}`, gone) };
  const starter = e.by && live.get(e.by.id);
  const ofAgent = e.by && (starter?.kind ?? e.by.kind) !== "shell";
  const [who, by] = ofAgent ? [whoOf(agent, e.by, starter), byOf(agent, e.by, starter)] : role ? ["kalfa", "kalfa"] : ["you", "you"];
  const what = role ? roles[role] : "session";
  return { sign: role === "orchestrator" ? "lead" : "start", title, by: `${what}, started by ${by}`, tip: tipOf(`${who} started ${oneOf(what)}${place}: ${title}`, gone) };
}

/** What a move of a thread says; kalfa may have a verb that is not here. */
const verbs: Record<string, string> = {
  take: "took the request", ask: "asked back", reply: "replied", note: "wrote a note", answer: "answered", release: "released the request", done: "closed the request", drop: "dropped the request",
};

function moveOf(agent: string | undefined, t: ThreadEvent, gone: string | false): Omit<Said, "session"> {
  const title = `${t.by === "operator" ? "you" : t.by} ${t.verb === "request" ? `asked ${t.to}` : (verbs[t.verb] ?? t.verb)}`;
  return { sign: t.by === agent || t.by === "operator" ? "sent" : "got", title, by: t.summary, tip: tipOf(`${title}: ${t.summary}`, `${t.from} → ${t.to}`, gone) };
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
