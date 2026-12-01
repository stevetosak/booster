/** What the tests make the feed from. */

import type { AgentStatus, Project, Session } from "./core";

/** A session as "id@project:state"; no state is a shell. */
export function session(text: string): Session {
  const [, id, project, state] = /^(\w+)(?:@(\w+))?(?::(\w+))?$/.exec(text)!;
  return {
    id, kind: state ? "claude" : "shell", dir: "/p/" + (project ?? "x"), title: "", size: { cols: 80, rows: 24 }, started: "",
    ...(project ? { project, worktree: "/p/" + project, branch: "main" } : {}),
    ...(state ? { status: { state: state as AgentStatus["state"], since: "" } } : {}),
  };
}

export function project(name: string, ...worktrees: string[]): Project {
  const dirs = [`/p/${name}`, ...worktrees.map((w) => `/p/${name}-${w}`)];
  return { name, dir: dirs[0], worktrees: dirs.map((dir, i) => ({ dir, branch: i === 0 ? "main" : worktrees[i - 1] })) };
}
