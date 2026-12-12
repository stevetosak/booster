/** What the tests make the feed from. */

import type { AgentsTree, AgentStatus, BoardTask, Project, Session, TreeAgent, TreeNode, TreeThread } from "./core";

/** An agent's session as "id@project:state"; with no state it has not reported yet. */
export function session(text: string): Session {
  const [, id, project, state] = /^(\w+)(?:@(\w+))?(?::(\w+))?$/.exec(text)!;
  return {
    id, kind: "claude", dir: "/p/" + (project ?? "x"), title: "", size: { cols: 80, rows: 24 }, started: "",
    ...(project ? { project, worktree: "/p/" + project, branch: "main" } : {}),
    ...(state ? { status: { state: state as AgentStatus["state"], since: "" } } : {}),
  };
}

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
export const boardTask = (id: string, more: Partial<BoardTask> = {}): BoardTask => ({ id, goal: `goal ${id}`, status: "open", record: `/r/${id}.md`, updated: "2026-12-12T09:00:00Z", ...more });

/** A session's place in the Agents tree. */
export const node = (id: string, more: Partial<TreeNode> = {}): TreeNode => ({ id, started: [], ...more });

/** A thread that infra received from work and took at 10:20 UTC. */
export const thread = (id: string, more: Partial<TreeThread> = {}): TreeThread => ({
  id, summary: `summary ${id}`, from: { agent: "work" }, to: "infra", status: "taken", hops: 1, last: { verb: "take", by: "infra", at: "2026-12-12T10:20:00Z" }, workers: [], ...more,
});

/** An Agent that owns the Project of its name. */
export const agent = (name: string, more: Partial<TreeAgent> = {}): TreeAgent => ({
  name, store: `h/o/${name}`, systems: [], workers: [], threads: [], yours: [], repositories: [{ key: `h/o/${name}`, project: name, dir: `/p/${name}` }], activity: [], ...more,
});

export const tree = (agents: TreeAgent[], folders: TreeNode[] = [], more: Partial<AgentsTree> = {}): AgentsTree => ({ agents, folders, activity: [], readAt: "", problems: [], errors: [], ...more });
