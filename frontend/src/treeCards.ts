/** What the card of a row is of, by the key that the row carries in data-card. No DOM, no React. */

import type { Session, TreeAgent } from "./core";
import type { CardOf } from "./TreeCard";
import { liveIn, rowsOf, type NoMain, type TreeView } from "./tree";

/** None once its session is gone. none says why an Agent has no main session. */
export function cardOf(key: string, view: TreeView | null, live: readonly Session[], none: (agent: TreeAgent) => NoMain): CardOf | null {
  const [kind, id] = [key.slice(0, 1), key.slice(2)];
  const groups = view?.groups ?? [];
  switch (kind) {
    case "t": {
      const thread = groups.flatMap((g) => g.branches).flatMap((b) => [b, ...b.sent]).find((l) => l.key === id)?.thread;
      if (!thread) return null;
      const session = thread.session ? live.find((s) => s.id === thread.session) : undefined;
      return { thread, row: session && { session, node: { id: session.id, role: session.kalfaRole, started: [] }, end: "", done: false } };
    }
    case "p": {
      const past = groups.flatMap((g) => [...(g.past?.rows ?? []), ...g.branches.flatMap((b) => b.past)]).find((s) => s.id === id);
      return past ? { past } : null;
    }
    case "a": {
      const g = groups.find((g) => g.agent.name === id && !g.main);
      return g ? { agent: g.agent, none: none(g.agent) } : null;
    }
    case "g": {
      const g = view?.projects.find((g) => g.project.name === id);
      return g ? { project: g.project, starts: liveIn(g.rows).length === 0 } : null;
    }
    default: {
      const agent = groups.find((g) => g.main?.session.id === id);
      const rows = [...groups.flatMap((g) => [...g.line, ...g.branches.flatMap(rowsOf)]), ...(view?.projects.flatMap((g) => g.rows) ?? []), ...(view?.folders.rows ?? [])];
      const row = agent?.main ?? rows.find((r) => r.session.id === id);
      return row ? { agent: agent?.agent, row } : null;
    }
  }
}
