/**
 * What stands on the map: each Agent as a tree that grows to the right, from
 * its main session to what that one started and to the request threads that the
 * Agent received; and the threads between the trees. No DOM, no React.
 */

import { askedIn } from "./activity";
import type { Project, Session, TreeThread } from "./core";
import { isEnded } from "./ended";
import { plural } from "./overview";
import { sessionState, shownOf } from "./model";
import { ageOf, isHeld, lastMove, nowOf, rowsOf, type ThreadLine, type TreeGroup, type TreeRow, type TreeView } from "./tree";

interface Stands {
  id: string;
  /** As its mark shows it: the state of its session, "finished" once that one ended with its work done, or "none". */
  state: string;
  /** What hangs from it. */
  kids: readonly MapNode[];
}

/** The first box of a tree: an Agent with its main session, a Project that no Agent owns, or Folders. */
export interface HeadNode extends Stands {
  kind: "head";
  name: string;
  /** It has no session: it is a name at the foot of the map. */
  quiet: boolean;
  group?: TreeGroup;
  project?: Project;
}

export interface SessionNode extends Stands {
  kind: "session";
  row: TreeRow;
  /** An orchestrator, with the workers that it started. */
  leads: boolean;
  /** The Operator started it. */
  yours: boolean;
}

/** A request thread that its Agent received, which stands for the session on it. */
export interface ThreadNode extends Stands {
  kind: "thread";
  line: ThreadLine;
}

export type MapNode = HeadNode | SessionNode | ThreadNode;

/** A thread as a line, from what asked to where the thread stands under the Agent that it asks. */
export interface MapThread {
  id: string;
  from: string;
  to: string;
  thread: TreeThread;
}

export interface MapScene {
  trees: readonly HeadNode[];
  threads: readonly MapThread[];
  /** Every box, a tree after the other and each box before those that hang from it. */
  nodes: ReadonlyMap<string, MapNode>;
  /** The box that each one hangs from; none for a head. */
  over: ReadonlyMap<string, string>;
}

const headOf = (agent: string) => `a:${agent}`;
const boxOf = (session: Pick<Session, "id">) => `s:${session.id}`;
const threadOf = (id: string) => `t:${id}`;

const stateOf = (r: TreeRow) => (r.finished ? "finished" : sessionState(r.session));

function sessionNode(row: TreeRow, more: Partial<Pick<SessionNode, "kids" | "leads" | "yours">> = {}): SessionNode {
  return { kind: "session", id: boxOf(row.session), state: stateOf(row), row, kids: [], leads: false, yours: false, ...more };
}

/** The map of a tree. What has no Agent stands on it only with a session: a Project of its own, and Folders. */
export function mapScene({ groups, projects, folders }: TreeView): MapScene {
  /** The orchestrators that sent a thread, which is then no line of their Agent's main session. */
  const sentBy = new Map(groups.flatMap((g) => g.branches.flatMap((b) => b.sent.map(({ thread }): [string, string] => [thread.id, boxOf(b.lead!.session)]))));
  const agents = groups.map((group): HeadNode => {
    const { agent, main, line, branches } = group;
    const ofBranch = (b: TreeGroup["branches"][number]): MapNode[] => {
      if (b.lead) return [sessionNode(b.lead, { leads: true, kids: b.rows.map((r) => sessionNode(r)) })];
      if (!b.thread) return rowsOf(b).map((r) => sessionNode(r, { yours: true }));
      const state = isHeld(b.thread) ? "waiting" : b.session ? sessionState(b.session) : "none";
      return [{ kind: "thread", id: threadOf(b.thread.id), state, line: { ...b, thread: b.thread }, kids: b.rows.map((r) => sessionNode(r)) }];
    };
    const kids = [...line.map((r) => sessionNode(r)), ...branches.flatMap(ofBranch)];
    return { kind: "head", id: headOf(agent.name), name: agent.name, state: main ? stateOf(main) : "none", group, kids, quiet: !main && kids.length === 0 };
  });
  const others = [...projects.map((g): HeadNode => ({ kind: "head", id: `g:${g.project.name}`, name: g.project.name, state: "none", quiet: false, project: g.project, kids: g.rows.map((r) => sessionNode(r)) })), { kind: "head" as const, id: "f:", name: "Folders", state: "none", quiet: false, kids: folders.rows.map((r) => sessionNode(r)) }];
  const trees = [...agents, ...others.filter((t) => t.kids.length > 0)];

  const nodes = new Map<string, MapNode>();
  const over = new Map<string, string>();
  const add = (n: MapNode, above?: string) => {
    nodes.set(n.id, n);
    if (above !== undefined) over.set(n.id, above);
    for (const kid of n.kids) add(kid, n.id);
  };
  for (const t of trees) add(t);
  const threads = agents
    .flatMap((a) => a.kids)
    .flatMap((k) => (k.kind === "thread" ? { id: k.id, from: sentBy.get(k.line.thread.id) ?? headOf(k.line.thread.from.agent), to: k.id, thread: k.line.thread } : []))
    .filter((t) => nodes.has(t.from));
  return { trees, threads, nodes, over };
}

/** The session that a box stands for; none for an Agent with no main session and for a thread that nobody works on. */
export function sessionOf(n: MapNode): Session | undefined {
  if (n.kind === "session") return n.row.session;
  return n.kind === "thread" ? n.line.session : n.group?.main?.session;
}

/** The boxes by their sessions. */
export function boxesOf({ nodes }: MapScene): ReadonlyMap<string, string> {
  return new Map([...nodes.values()].flatMap((n): [string, string][] => (sessionOf(n) ? [[sessionOf(n)!.id, n.id]] : [])));
}

export const atWork = (n: MapNode): boolean => n.state === "working" || n.state === "background";

/** What decides where the boxes stand: while it says the same, none of them moves. */
export function shapeOf({ trees, threads }: MapScene): string {
  const say = (n: MapNode): string => (n.kids.length > 0 ? `${n.id}(${n.kids.map(say).join()})` : n.id);
  return `${trees.map((t) => (t.quiet ? `quiet ${t.name}` : say(t))).join(" ")} ${threads.map((t) => `${t.from}>${t.to}`).join()}`;
}

/** The box and what belongs to it: what hangs from it, what it hangs from, and the other ends of its threads with their Agents. */
export function kinOf({ nodes, over, threads }: MapScene, id: string): ReadonlySet<string> {
  const kin = new Set<string>();
  const addWithKids = (n: MapNode | undefined) => {
    if (!n) return;
    kin.add(n.id);
    n.kids.forEach(addWithKids);
  };
  const addWithHead = (at: string | undefined) => {
    for (; at !== undefined; at = over.get(at)) kin.add(at);
  };
  addWithKids(nodes.get(id));
  addWithHead(over.get(id));
  for (const t of threads.filter((t) => kin.has(t.from) || kin.has(t.to))) {
    addWithHead(t.from);
    addWithHead(t.to);
  }
  return kin;
}

/** What a box says under its name: that it asks, in the light of what waits, then words, then what it works on as code. */
export interface MapWords {
  asks?: string;
  text?: string;
  code?: string;
  /** For how long, once it is a minute: "12 min". */
  age?: string;
}

/** The words of a session or a thread. An agent that thinks between two tools says nothing new: null. */
export function wordsOf(n: SessionNode | ThreadNode, home: string, now: Date): MapWords | null {
  if (n.kind === "session") {
    if (n.row.finished) return { text: n.row.finished.finished.text };
    const words = wordsOfSession(n.row.session, home, now);
    return words && n.yours ? { ...words, text: ["yours", words.text].filter(Boolean).join(", ") } : words;
  }
  const { thread, session } = n.line;
  if (isHeld(thread)) return { asks: "waits for your release" };
  if (session) return wordsOfSession(session, home, now);
  return { text: lastMove(thread), ...agedBy(thread.last.at, now) };
}

function wordsOfSession(s: Session, home: string, now: Date): MapWords | null {
  if (isEnded(s)) return { asks: "its program ended" };
  const state = sessionState(s);
  if (state === "waiting") {
    const { words, what, code } = askedIn(s, home);
    return { asks: words.replace(/:$/, ""), text: what, code };
  }
  if (state === "background") return { text: `${plural(shownOf(s)!.background!, "task", "tasks")} in the background` };
  if (state === "working") {
    if (!s.tool) return null;
    const { words, code, text } = nowOf(s, home, now);
    return { text: [words, text].filter(Boolean).join(" "), code };
  }
  const since = shownOf(s)?.since;
  return since === undefined ? { text: "nothing reported yet" } : { text: state, ...agedBy(since, now) };
}

function agedBy(since: string, now: Date): Pick<MapWords, "age"> {
  const age = ageOf(since, now);
  return age && age !== "now" ? { age } : {};
}
