import { useCallback, useEffect, useRef, useState } from "react";
import type { AgentsTree, Core, Feed } from "./core";

/** How often a tree on the screen is read again; the core reads kalfa at most as often. */
const readEvery = 60_000;

export interface AgentsTreeState {
  /** None before the first answer. */
  tree: AgentsTree | null;
  /** Why the last read failed. */
  error: string;
  /** Reads it now; kalfa too, with refresh. */
  read(refresh: boolean): void;
}

/**
 * The core's Agents tree while a view shows it: read at once, every minute,
 * and when a session or a Project comes or goes, since the feed tells those.
 * An answer that says the same as the last one changes nothing, so a window
 * at rest draws nothing.
 */
export function useAgentsTree(core: Core, on: boolean, connected: boolean, feed: Feed | null): AgentsTreeState {
  const [state, setState] = useState<{ tree: AgentsTree | null; error: string }>({ tree: null, error: "" });
  const last = useRef("");

  const read = useCallback(
    (refresh: boolean) => {
      core.agents(refresh).then(
        (tree) => {
          const says = JSON.stringify({ ...tree, readAt: "" });
          if (says === last.current) return;
          last.current = says;
          setState({ tree, error: "" });
        },
        (e: unknown) => {
          last.current = "";
          const error = e instanceof Error ? e.message : String(e);
          setState((s) => (s.error === error ? s : { ...s, error }));
        },
      );
    },
    [core],
  );

  const open = feed ? [...feed.sessions.map((s) => s.id), ...feed.projects.map((p) => p.name)].join("\n") : null;
  const reads = on && connected && open !== null;
  useEffect(() => {
    if (reads) read(false);
  }, [reads, open, read]);
  useEffect(() => {
    if (!reads) return;
    const t = setInterval(() => read(false), readEvery);
    return () => clearInterval(t);
  }, [reads, read]);

  return { ...state, read };
}
