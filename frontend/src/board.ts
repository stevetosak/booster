/** What the Board shows of one Project. No DOM, no React. */

import type { Board, BoardProject, BoardTask, Session } from "./core";

export interface BoardSection {
  project: BoardProject;
  open: BoardTask[];
  closed: BoardTask[];
  /** What went wrong: reads that failed, pages that kalfa left out. */
  faults: string[];
}

/** The Projects that have something to show, those with open Tasks first. */
export function sectionsOf(board: Board): BoardSection[] {
  const sections = board.projects
    .map((project) => ({
      project,
      open: project.tasks.filter((t) => t.status === "open"),
      closed: project.tasks.filter((t) => t.status === "closed"),
      faults: [...project.errors, ...project.problems],
    }))
    .filter((s) => s.open.length + s.closed.length + s.faults.length + s.project.plans.length + s.project.deferred.length > 0);
  return [...sections.filter((s) => s.open.length > 0), ...sections.filter((s) => s.open.length === 0)];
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
