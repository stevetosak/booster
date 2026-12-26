/** What the tests share: what they make the feed from, and how they reach an element of a component. */

import { isValidElement, type ReactNode } from "react";
import type { AgentsTree, AgentStatus, Card, CardClosed, CardJoined, CodeElsewhere, OverviewTask, FinishedSession, PastSession, Project, Session, TreeAgent, TreeNode, TreeOrchestrator, TreeThread, WaitingResult, WorkElsewhere } from "./core";

/** What two states show of an idle agent: "asks" for one whose last text asks "Merge it?", "background" for one that left a task running. */
const shownStates: Record<string, Pick<Session, "status" | "shown">> = {
  asks: { status: { state: "idle", since: "" }, shown: { state: "waiting", since: "", question: "Merge it?" } },
  background: { status: { state: "idle", since: "", background: 1 }, shown: { state: "working", since: "", background: 1 } },
};

/** An agent's session as "id@project:state"; with no state it has not reported yet. */
export function session(text: string): Session {
  const [, id, project, state] = /^(\w+)(?:@(\w+))?(?::(\w+))?$/.exec(text)!;
  return {
    id, kind: "claude", dir: "/p/" + (project ?? "x"), title: "", size: { cols: 80, rows: 24 }, started: "",
    ...(project ? { project, worktree: "/p/" + project, branch: "main" } : {}),
    ...(state ? (shownStates[state] ?? { status: { state: state as AgentStatus["state"], since: "" } }) : {}),
  };
}

/** A worker that finished its work at 14:05 UTC on 13 December 2026, as "id@project"; more says who got its result. */
export const finished = (text: string, more: Partial<FinishedSession> = {}): FinishedSession => {
  const s = session(text);
  return { ...s, kalfaRole: "worker", finished: { task: `task-${s.id}`, text: `result of ${s.id}` }, ended: "2026-12-13T14:05:00Z", ...more };
};

/** A worker that ended at 14:05 UTC on 13 December 2026, as "id@agent", with nothing that says what came of it. */
export const past = (text: string, more: Partial<PastSession> = {}): PastSession => {
  const [id, agent] = text.split("@");
  return { id, kind: "claude", dir: `/p/${agent ?? "x"}`, label: id, ...(agent && { agent, role: "worker" }), started: "2026-12-13T13:05:00Z", ended: "2026-12-13T14:05:00Z", ...more };
};

/** A shell as "id@project", in that checkout of it, or in a folder of no Project as "id". */
export function shell(text: string, dir?: string): Session {
  const s: Session = { ...session(text), kind: "shell" };
  return dir === undefined ? s : { ...s, dir, ...(s.project ? { worktree: dir } : {}) };
}

export function project(name: string, ...worktrees: string[]): Project {
  const dirs = [`/p/${name}`, ...worktrees.map((w) => `/p/${name}-${w}`)];
  return { name, dir: dirs[0], worktrees: dirs.map((dir, i) => ({ dir, branch: i === 0 ? "main" : worktrees[i - 1] })) };
}

/** An open Task of kalfa's. */
export const overviewTask = (id: string, more: Partial<OverviewTask> = {}): OverviewTask => ({ id, goal: `goal ${id}`, status: "open", record: `/r/${id}.md`, updated: "2026-12-12T09:00:00Z", ...more });

/** A session's place in the Agents tree. */
export const node = (id: string, more: Partial<TreeNode> = {}): TreeNode => ({ id, started: [], ...more });

/** An orchestrator's place in the tree. */
export const orchestrator = (id: string, more: Partial<TreeOrchestrator> = {}): TreeOrchestrator => ({ ...node(id, { role: "orchestrator" }), sent: [], ...more });

/** A thread that infra received from work and took at 10:20 UTC. */
export const thread = (id: string, more: Partial<TreeThread> = {}): TreeThread => ({
  id, summary: `summary ${id}`, from: { agent: "work" }, to: "infra", status: "taken", hops: 1, last: { verb: "take", by: "infra", at: "2026-12-12T10:20:00Z" }, workers: [], ...more,
});

/** An Agent that owns the Project of its name. */
export const agent = (name: string, more: Partial<TreeAgent> = {}): TreeAgent => ({
  name, store: `h/o/${name}`, systems: [], workers: [], threads: [], yours: [], repositories: [{ key: `h/o/${name}`, project: name, dir: `/p/${name}` }], activity: [], ...more,
});

export const tree = (agents: TreeAgent[], folders: TreeNode[] = [], more: Partial<AgentsTree> = {}): AgentsTree => ({ agents, folders, activity: [], readAt: "", problems: [], errors: [], ...more });

/** A result that the Operator has not seen, as "id@agent:session", or "id@agent" when it waits for a main session to start. */
export function result(text: string, more: Partial<WaitingResult> = {}): WaitingResult {
  const [id, agent, session] = text.split(/[@:]/);
  return { id, agent, ...(session ? { session } : {}), text: `result ${id}`, seen: false, ...more };
}

/** A raw card of Inbox as "id@project", its note written at 15:00 UTC on 1 December 2026. */
export function card(text: string, more: Partial<Card> = {}): Card {
  const [id, project] = text.split("@");
  return { id, project, column: "inbox", notes: [{ text: `idea ${id}`, written: "2026-12-01T15:00:00Z" }], ...more };
}

/** What a card has that was made of two others, or of parts. */
export const joined = (how: CardJoined["how"], plan = how === "topic", parts = [card("j1@p"), card("j2@p")]): Pick<Card, "joined" | "notes"> => ({
  joined: { how, ...(plan && { plan }), at: "2026-12-02T09:00:00Z", cards: parts },
  notes: parts.flatMap((p) => p.notes),
});

/** What a closed card has: at that moment, by hand unless more says another way. */
export const closedAt = (at: string, more: Partial<CardClosed> = {}): Pick<Card, "column" | "closed"> => ({ column: "done", closed: { how: "hand", at, ...more } });

/** Unfinished code on the other machine that a click brings. */
export const codeThere = (more: Partial<CodeElsewhere> = {}): CodeElsewhere => ({ state: "comes", commits: 3, edits: true, files: 4, untracked: 2, leftOut: 0, ...more });

/** A Task of the Project harbor that macbook has, last heard of at 20:00 UTC on 26 December 2026 with no session in work on it. */
export const work = (id: string, more: Partial<WorkElsewhere> = {}): WorkElsewhere => ({
  id, project: "github.com/pier/harbor", role: "worker", goal: `goal ${id}`, folder: "/p/harbor", from: { machine: "macbook", said: "2026-12-26T20:00:00Z", inWork: false }, code: codeThere(), ...more,
});

/** The props of the first element of a tree that has a class; a component's own elements are not in it. */
export function propsOf(node: ReactNode, className: string): Record<string, unknown> | undefined {
  if (Array.isArray(node)) return node.map((n) => propsOf(n, className)).find(Boolean);
  if (!isValidElement<Record<string, unknown>>(node)) return undefined;
  return node.props.className === className ? node.props : propsOf(node.props.children as ReactNode, className);
}
