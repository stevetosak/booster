/** The Agents band of the Board, worked out from kalfa's Agents and the feed. No DOM, no React. */

import type { AgentRole, BoardAgent, BoardAgents, BoardThread, HostSession, Session } from "./core";
import { plural } from "./board";
import { shortDir, tabTitle } from "./model";

/** A live session of an Agent, as a mark on its head. */
export interface AgentMark {
  session: Session;
  role?: AgentRole;
  state: "waiting" | "working" | "starting" | "idle" | "none";
  /** Its Project, or its folder for a session in Folders. */
  place: string;
  /** Its branch and what it does or asks, for the tooltip. */
  tip: string;
}

/** An Agent's head: its name, what it owns, its sessions and how many threads it is on. */
export interface AgentHead {
  name: string;
  meta: string;
  /** One of its sessions waits for the Operator, or one of its threads does. */
  yours: boolean;
  marks: AgentMark[];
  threads: number;
}

/** One live thread, once, with its route and whose move it is. */
export interface ThreadLine {
  thread: BoardThread;
  /** It waits for the Operator's release. */
  yours: boolean;
  /** kalfa's status, or "waits for you". */
  status: string;
  /** What happened last and whose move it is, or how the Operator releases it. */
  last: string;
  /** How long ago it happened last: "now", "6 min", "2 h", "3 d". */
  age: string;
  /** The live session whose move it is; for a thread that waits for the Operator, the asking one. */
  target?: Session;
}

export interface AgentsBand {
  heads: AgentHead[];
  lines: ThreadLine[];
  /** Reads that failed, registry and thread files that kalfa left out. */
  faults: string[];
}

/**
 * The band, or null when kalfa has no Agents. A query narrows the threads to
 * those that name it, and the heads to those it names or that a shown thread
 * joins; with nothing left the band is null.
 */
export function agentsBand(agents: BoardAgents | undefined, live: Session[], home: string, now = new Date(), query = ""): AgentsBand | null {
  if (!agents || agents.agents.length === 0) return null;
  const q = query.trim().toLowerCase();
  const has = (...texts: string[]) => !q || texts.some((t) => t.toLowerCase().includes(q));
  const byId = new Map(live.map((s) => [s.id, s]));
  const heads = agents.agents.map((a) => headOf(a, agents.threads, byId, home));
  const lines = agents.threads
    .filter((t) => has(t.summary, t.id, t.from.agent, t.to))
    .map((t) => lineOf(t, agents.agents, byId, now))
    .sort((a, b) => Number(b.yours) - Number(a.yours) || Date.parse(b.thread.last.at) - Date.parse(a.thread.last.at));
  const joined = new Set(lines.flatMap((l) => [l.thread.from.agent, l.thread.to]));
  const shown = heads.filter((h) => !q || has(h.name) || joined.has(h.name));
  if (q && shown.length === 0 && lines.length === 0) return null;
  return { heads: shown, lines, faults: q ? [] : [...agents.errors, ...agents.problems] };
}

function headOf(a: BoardAgent, threads: BoardThread[], live: Map<string, Session>, home: string): AgentHead {
  const marks = a.sessions.flatMap(({ id, role }) => {
    const s = live.get(id); // the Board may be a minute old: a session that ended is left out
    return s ? [markOf(s, role, home)] : [];
  });
  const mine = threads.filter((t) => t.from.agent === a.name || t.to === a.name);
  return {
    name: a.name,
    meta: metaOf(a),
    yours: marks.some((m) => m.state === "waiting") || mine.some(waitsForOperator),
    marks,
    threads: mine.length,
  };
}

function markOf(s: Session, role: AgentMark["role"], home: string): AgentMark {
  const state = s.status?.state ?? "none";
  const doing = state === "waiting" ? `waits for you${s.status?.detail ? `: ${s.status.detail}` : ""}` : tabTitle(s);
  return { session: s, role, state, place: s.project ?? shortDir(s.dir, home), tip: [s.branch, doing].filter(Boolean).join(" — ") };
}

/** What an Agent owns, in a line: its store, then its systems, else its repositories. */
export function metaOf(a: BoardAgent): string {
  const short = (key: string) => key.slice(key.lastIndexOf("/") + 1);
  const owns = a.systems?.length ? a.systems.join(", ") : listed(a.repositories.map(short), 3);
  const store = a.store ? `store ${short(a.store)}` : "no store, so no main session";
  return owns ? `${store} · ${owns}` : store;
}

function listed(names: string[], most: number): string {
  return names.length > most ? `${names.slice(0, most).join(", ")} +${names.length - most}` : names.join(", ");
}

const waitsForOperator = (t: BoardThread) => t.waits === "operator";

function lineOf(t: BoardThread, agents: BoardAgent[], live: Map<string, Session>, now: Date): ThreadLine {
  const yours = waitsForOperator(t);
  // The receiver takes and works on it; the asker replies to a question and
  // checks an answer. A thread that waits for the Operator shows its asker.
  const askers = yours || t.status === "question" || t.status === "answered";
  const mover = askers ? t.from.agent : t.to;
  const own = askers ? [t.from.session, t.sessions?.asker] : [t.taker, t.sessions?.receiver];
  const target = own.map((ref) => sessionOf(ref, live)).find(Boolean) ?? mainOf(agents.find((a) => a.name === mover), live);
  return {
    thread: t,
    yours,
    status: yours ? "waits for you" : t.status,
    last: yours ? `hop ${t.hops}: kalfa request release ${t.id}` : `${lastMove(t)} · ${mover}'s move`,
    age: ageOf(t.last.at, now),
    target,
  };
}

function sessionOf(ref: HostSession | undefined, live: Map<string, Session>): Session | undefined {
  return ref?.host === "booster" ? live.get(ref.id) : undefined;
}

function mainOf(agent: BoardAgent | undefined, live: Map<string, Session>): Session | undefined {
  const main = agent?.sessions.find((s) => s.role === "main");
  return main && live.get(main.id);
}

const moves: Record<string, string> = {
  request: "asked",
  take: "took it",
  ask: "asked back",
  reply: "replied",
  note: "wrote a note",
  answer: "answered",
  release: "released it",
};

/** What happened last, in words: "infra took it", "you released it". */
export function lastMove(t: BoardThread): string {
  const who = t.last.by === "operator" ? "you" : t.last.by;
  return `${who} ${moves[t.last.verb] ?? t.last.verb}`;
}

/** How long ago a time was, short: "now" under a minute, then "6 min", "2 h", "3 d". */
export function ageOf(iso: string, now = new Date()): string {
  const s = Math.max(0, Math.round((now.getTime() - Date.parse(iso)) / 1000));
  if (Number.isNaN(s)) return "";
  if (s < 60) return "now";
  if (s < 3600) return `${Math.floor(s / 60)} min`;
  if (s < 86400) return `${Math.floor(s / 3600)} h`;
  return `${Math.floor(s / 86400)} d`;
}

/** A head's count of threads: "1 thread", "3 threads". */
export const threadCount = (n: number) => plural(n, "thread", "threads");
