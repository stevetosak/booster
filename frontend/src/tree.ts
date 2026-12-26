/** The Agents tree, worked out from the core's answer and the feed: what each group, row and card says. No DOM, no React. */

import { plural } from "./overview";
import type { AgentsTree, FinishedSession, PastSession, Project, Session, ToolNow, TreeAgent, TreeNode, TreeRepository, TreeTask, TreeThread } from "./core";
import { baseName, questionIn, sessionState, shortDir, shownOf, stateCounts } from "./model";

/** One session, as a station on its Agent's line. */
export interface TreeRow {
  session: Session;
  node: TreeNode;
  /** Its one word at the end: the repository, when it is not the Agent's store. */
  end: string;
  /** A worker or an orchestrator that closed its Task: it dims until its session closes, unless it works again. */
  done: boolean;
  /** The session once it finished its work: it ended, and only its row is left. */
  finished?: FinishedSession;
  /** Another machine has its work now. */
  moved?: TreeTask["moved"];
}

/** A request thread as one line: its heading under the Agent that received it, or the line under the orchestrator that sent it. */
export interface ThreadLine {
  /** Of this line: a thread can have both. */
  key: string;
  thread: TreeThread;
  /** The live session on the thread, for which the heading stands. */
  session?: Session;
  /** Where a click goes: that session, else the main one of the Agent that received the thread. */
  target?: Session;
}

/** A heading that branches off the main line, and its sessions: an orchestrator, a thread the Agent received, or, with neither, the Operator's own sessions. */
export interface TreeBranch extends Partial<ThreadLine> {
  key: string;
  /** The orchestrator, whose row is the heading. */
  lead?: TreeRow;
  rows: TreeRow[];
  /** The past sessions that one of its sessions started, or that worked on its thread. */
  past: PastSession[];
  /** The live threads that the orchestrator sent. */
  sent: ThreadLine[];
}

/** The sessions of a branch that have a row, the orchestrator first. */
export const rowsOf = (b: TreeBranch): TreeRow[] => (b.lead ? [b.lead, ...b.rows] : b.rows);

/** The sessions of rows, without the finished ones, which live no more. */
export const liveIn = (rows: readonly TreeRow[]): Session[] => rows.filter((r) => !r.finished).map((r) => r.session);

/** What the end of a header says: the sessions that wait, else those that work, else how many are idle. */
export interface Count {
  kind: "waits" | "working" | "idle";
  text: string;
}

export interface TreeGroup {
  agent: TreeAgent;
  main?: TreeRow;
  /** The sessions that the main one started, each with those that it started after it. */
  line: TreeRow[];
  branches: TreeBranch[];
  /** The past sessions that stand under nothing that is still there, and how many the Agent has in all; none while the tree does not show them. */
  past: { rows: PastSession[]; all: number } | null;
  count: Count | null;
}

/** A Project that no Agent owns, with its sessions. */
export interface ProjectGroup {
  project: Project;
  rows: TreeRow[];
  count: Count | null;
}

export interface TreeView {
  groups: TreeGroup[];
  projects: ProjectGroup[];
  folders: { rows: TreeRow[]; count: Count | null };
  /** Reads of kalfa that failed, and the registry and thread files it left out. */
  faults: string[];
}

/** The key of the Folders group among the folded ones; an Agent has its name, which has no space. */
export const foldersGroup = " folders";
export const projectGroup = (project: string): string => `project ${project}`;

/** What the agents have done, as their programs' states with their starts: it stays the same while all rest. A background task writes nothing of kalfa's. */
export function agentMoves(live: readonly Session[]): string {
  return live.map((s) => `${s.id} ${s.status?.state} ${s.status?.since}`).join("\n");
}

/** How long a tree of agents at rest is good, in ms: the Operator can still change kalfa's records by hand. */
const restingFor = 10 * 60_000;

/** What a read may take, in ms: a move in that time may have come too late for it. */
const readTakes = 10_000;

/** kalfa may say something new since it was read: an agent works, or changed its state since, or the read is old. */
export function readDue(live: readonly Session[], { readAt, movedAt }: { readAt: number; movedAt: number }, now: number): boolean {
  return live.some((s) => s.status?.state === "working") || movedAt > readAt - readTakes || now - readAt >= restingFor;
}

/**
 * The tree with what the feed says of each session. A session that ended since
 * the core's answer is left out, and what it started stays; one that finished
 * its work keeps its row, and is in no count.
 */
export function treeView(tree: AgentsTree, live: readonly Session[], finished: readonly FinishedSession[] = [], projects: readonly Project[] = []): TreeView {
  const byId = new Map(live.map((s) => [s.id, s]));
  const ended = new Map(finished.map((s) => [s.id, s]));
  const hasOwnRow = (node: TreeNode) => byId.has(node.id) || ended.has(node.id);
  const rowOf = (node: TreeNode, store: string | undefined): TreeRow[] => {
    const [session, over] = [byId.get(node.id), ended.get(node.id)];
    const own: TreeRow[] = session
      ? [{ session, node, ...endOf(session, node, store), done: isDone(session, node) }]
      : over
        ? [{ session: over, node, end: "", done: false, finished: over }]
        : [];
    return [...own, ...node.started.flatMap((n) => rowOf(n, store))];
  };
  const threadLines = new Map(
    tree.agents.flatMap((a) =>
      a.threads.map((thread): [string, ThreadLine] => {
        const session = byId.get(thread.session ?? "");
        return [thread.id, { key: thread.id, thread, session, target: session ?? byId.get(a.main ?? "") }];
      }),
    ),
  );
  const groups = tree.agents.map((agent): TreeGroup => {
    const store = projectOfAgent(agent);
    const rows = (nodes: TreeNode[]) => nodes.flatMap((n) => rowOf(n, store));
    const main = agent.main ? rowOf({ id: agent.main, role: "main", started: [] }, store)[0] : undefined;
    const orchestrators = agent.orchestrators ?? [];
    // With its orchestrator gone a worker is one like the others.
    const line = rows([...agent.workers, ...orchestrators.filter((o) => !hasOwnRow(o))]);
    const led = orchestrators
      .filter(hasOwnRow)
      .map((o): TreeBranch => {
        const [lead, ...own] = rowOf(o, store);
        return { key: o.id, lead, rows: own, past: [], sent: o.sent.flatMap((id) => threadLines.get(id) ?? []).map((l) => ({ ...l, key: `sent ${l.key}` })) };
      });
    const threads = agent.threads.map((t): TreeBranch => ({ ...threadLines.get(t.id)!, rows: rows(t.workers), past: [], sent: [] }));
    const yours = rows(agent.yours);
    const branches = [...led, ...threads, ...(yours.length > 0 ? [{ key: "yours", rows: yours, past: [], sent: [] }] : [])];
    // The sessions on the threads have no row: the heading stands for them, and a sent thread's is of its own Agent.
    const heads = threads.flatMap((b) => b.session ?? []);
    const listed = liveIn([...line, ...branches.flatMap(rowsOf)].filter((r) => !r.done));
    const others = new Map([...heads, ...listed].map((s) => [s.id, s]));
    if (main) others.delete(main.session.id);
    // One that runs again, or whose row stays, is not past here.
    const past = (agent.past?.sessions ?? []).filter((s) => !byId.has(s.id) && !ended.has(s.id));
    const under = (b: TreeBranch) => past.filter((s) => s.under && (s.under === b.thread?.id || rowsOf(b).some((r) => r.session.id === s.under)));
    for (const b of branches) b.past = under(b);
    const alone = past.filter((s) => !branches.some((b) => b.past.includes(s)));
    return { agent, main, line, branches, past: agent.past ? { rows: alone, all: agent.past.all } : null, count: countOf(main?.session, [...others.values()]) };
  });
  const unowned = tree.folders.flatMap((n) => rowOf(n, undefined));
  const lone = projects.filter((p) => !isOwned(tree, p));
  const ofProjects = lone.map((project): ProjectGroup => {
    const rows = unowned.filter((r) => r.session.project === project.name).map((r) => (r.moved ? r : { ...r, end: "" }));
    return { project, rows, count: countOf(undefined, liveIn(rows)) };
  });
  const folders = unowned.filter((r) => !lone.some((p) => p.name === r.session.project));
  return { groups, projects: ofProjects, folders: { rows: folders, count: countOf(undefined, liveIn(folders)) }, faults: [...tree.errors, ...tree.problems] };
}

const isOwned = (tree: AgentsTree, project: Project): boolean => ownerOf(tree, project) !== undefined;

export function ownerOf(tree: AgentsTree, project: Project): TreeAgent | undefined {
  const key = project.worktrees?.[0]?.key;
  return tree.agents.find((a) => a.repositories.some((r) => r.project === project.name || (key !== undefined && r.key === key)));
}

const quietShown = 5;

/** The Projects that the tree lists: beside Agents only the first ones with no session, the one on the screen, and never all but one. */
export function listedProjects({ groups, projects }: TreeView, onScreen: string | null, all: boolean): { shown: ProjectGroup[]; more: number } {
  const quiet = projects.filter((p) => p.rows.length === 0 && p.project.name !== onScreen);
  if (all || groups.length === 0 || quiet.length <= quietShown + 1) return { shown: projects, more: 0 };
  const left = new Set(quiet.slice(quietShown));
  return { shown: projects.filter((p) => !left.has(p)), more: left.size };
}

/** The Project of an Agent: its store, when booster has it. */
export const projectOfAgent = (agent: TreeAgent): string | undefined => agent.repositories.find((r) => r.key === agent.store)?.project;

/** The Project of a session outside the Agent's store, or its folder's name in no Project. */
function placeName(s: Session, store: string | undefined): string {
  if (s.project) return s.project === store ? "" : s.project;
  return baseName(s.dir);
}

/** Where its work went says more than where the session is. */
function endOf(s: Session, node: TreeNode, store: string | undefined): Pick<TreeRow, "end" | "moved"> {
  const moved = movedOf(s, node.task);
  return moved ? { end: `on ${moved.to}`, moved } : { end: placeName(s, store) };
}

/** Where the work of a session went; undefined for one that has its work still, or had none. */
export function movedOf(session: Pick<Session, "id">, task: TreeTask | undefined): TreeTask["moved"] {
  return task?.moved?.session.id === session.id ? task.moved : undefined;
}

/** The row of a live session, wherever it stands in the tree. */
export function rowOfSession(view: TreeView | null, id: string): TreeRow | undefined {
  const rows = view ? [...view.groups.flatMap((g) => [...(g.main ? [g.main] : []), ...g.line, ...g.branches.flatMap(rowsOf)]), ...view.projects.flatMap((g) => g.rows), ...view.folders.rows] : [];
  return rows.find((r) => r.session.id === id && !r.finished);
}

function isDone(s: Session, node: TreeNode): boolean {
  return (node.role === "worker" || node.role === "orchestrator") && node.task?.status === "closed" && !["working", "background", "waiting"].includes(sessionState(s));
}

/** The main session shows its own state in the header, so it counts where it waits or works, and not among the idle ones. */
function countOf(main: Session | undefined, others: Session[]): Count | null {
  const counts = stateCounts(main ? [main, ...others] : others);
  if (counts.waiting > 0) return { kind: "waits", text: plural(counts.waiting, "waits", "wait") };
  if (counts.working > 0) return { kind: "working", text: `${counts.working} working` };
  return others.length > 0 ? { kind: "idle", text: `${others.length} idle` } : null;
}

/** What an Agent says in the place of the main session that it has not. */
export interface NoMain {
  /** In full, as the header with sessions under it and the card say it. */
  says: string;
  /** At the end of a header that is one line; "" where nothing is out of the ordinary. */
  word: string;
  /** What a click on the header does about it. */
  click?: string;
}

/** offered: its repository is not on this machine; starts: the session is on its way. */
export function noMain(agent: TreeAgent, { offered, starts }: { offered: boolean; starts: boolean }): NoMain {
  if (!agent.store) return { says: "no store, so no main session", word: "no store" };
  if (offered) return { says: "its repository is not here", word: "clone or add", click: "a click clones or adds it" };
  if (starts) return { says: "its main session starts", word: "starts" };
  return { says: "no main session runs", word: "", click: "a click starts one" };
}

/** The thread waits for the Operator's release. */
export const isHeld = (t: TreeThread) => t.waits === "operator";

/** What a session does now: words, then what they are about, as code or as text, and since when. */
export interface Now {
  words: string;
  code?: string;
  text?: string;
  /** "3 min", once it is a minute. */
  age: string;
}

export function nowOf(s: Session, home: string, now: Date): Now {
  const status = shownOf(s);
  if (!status) return { words: "nothing reported yet", age: "" };
  const age = (since: string) => {
    const text = ageOf(since, now);
    return text === "now" ? "" : text;
  };
  const tool = s.tool && toolText(s.tool, s.worktree ?? s.dir, home);
  const asks = questionIn(s);
  if (asks) return { words: "asks:", text: asks, age: age(status.since) };
  if (status.background) return { words: `works, ${status.background} in background`, age: age(status.since) };
  switch (status.state) {
    case "waiting":
      // The tool it asks about is the one that the question names.
      if (tool && status.detail === s.tool!.name) return { ...tool, words: `waits for you: ${tool.words}`, age: age(status.since) };
      return { words: status.detail ? `waits for you: ${status.detail}` : "waits for you", age: age(status.since) };
    case "working":
      return tool ? { ...tool, age: age(s.tool!.since) } : { words: "works", age: age(status.since) };
    case "starting":
      return { words: "starts", age: age(status.since) };
    case "idle":
      return { words: "idle", age: age(status.since) };
  }
}

/** A tool with what it works on: a file as its path in the checkout, a command as it is, a question as text. */
export function toolText(t: ToolNow, dir: string, home: string): { words: string; code?: string; text?: string } {
  const mcp = /^mcp__(.+?)__(.+)$/.exec(t.name);
  if (mcp) return { words: mcp[1], code: mcp[2] };
  if (t.name === "AskUserQuestion") return { words: "a question", text: t.detail };
  if (!t.detail) return { words: t.name };
  if (t.name === "Agent") return { words: "a subagent", text: t.detail };
  if (t.name === "Bash") return { words: t.name, code: t.detail };
  return { words: t.name, code: t.detail.startsWith(`${dir}/`) ? t.detail.slice(dir.length + 1) : shortDir(t.detail, home) };
}

/** What happened last on a thread and whose move it is, or that it waits for the Operator's release. */
export function threadText(t: TreeThread, now: Date): string {
  if (isHeld(t)) return ["waits for your release", t.release].filter(Boolean).join(": ");
  const mover = t.status === "question" || t.status === "answered" ? t.from.agent : t.to;
  const age = ageOf(t.last.at, now);
  return `${lastMove(t)}${age && age !== "now" ? ` ${age} ago` : ""}; ${mover}'s move`;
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

/** What happened last on a thread, in words: "infra took it", "you released it". */
export function lastMove(t: Pick<TreeThread, "last">): string {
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

/** A repository's name: its Project in booster, else the last part of its key. */
export function repositoryName(r: TreeRepository): string {
  return r.project ?? r.key.slice(r.key.lastIndexOf("/") + 1);
}

/** The repository of an Agent that has one only: its place is in the header, and a group with more ends with a line of them. */
export const onlyRepository = (agent: TreeAgent): TreeRepository | undefined => (agent.repositories.length === 1 ? agent.repositories[0] : undefined);

/** How many repositories a group names before it counts the rest. */
const repositoriesShown = 3;

/** The repositories that a group's foot names, and how many it leaves to a click: never only one. */
export function footOf(list: readonly TreeRepository[], all: boolean): { named: readonly TreeRepository[]; more: number } {
  const fits = all || list.length <= repositoriesShown + 1;
  return { named: fits ? list : list.slice(0, repositoriesShown), more: fits ? 0 : list.length - repositoriesShown };
}
