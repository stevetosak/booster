import { useCallback, useEffect, useRef, useState } from "react";
import type { AgentChange, AgentsTree, Core, Feed } from "./core";
import { withChange } from "./kalfa";
import { agentMoves, readDue } from "./tree";

/** How often the window looks whether the tree on the screen is to be read again; the core reads kalfa at most as often. */
const lookEvery = 60_000;

export interface AgentsTreeState {
  /** None before the first answer. */
  tree: AgentsTree | null;
  /** Why the last read failed. */
  error: string;
  /** Reads it now; kalfa too, with refresh. */
  read(refresh: boolean): void;
  took(change: AgentChange, gone: boolean): void;
}

/**
 * The core's Agents tree while a view shows it: read at once, when a session
 * or a Project comes or goes, since the feed tells those, when work goes to
 * another machine or comes from it (works names what is there), and every minute
 * while an agent works or after one did, since only that changes what kalfa
 * says; a read runs kalfa a few times per Project, which takes seconds, so a window that starts first shows what the core
 * knows from its last one. An answer that says the same as the last one changes nothing, so a window
 * at rest draws nothing. past asks for the Agents' last past sessions too.
 */
export function useAgentsTree(core: Core, on: boolean, connected: boolean, feed: Feed | null, past: boolean, works: string): AgentsTreeState {
  const [state, setState] = useState<{ tree: AgentsTree | null; error: string }>({ tree: null, error: "" });
  const last = useRef("");
  const sessions = useRef(feed?.sessions ?? []);
  /** What is asked for now: an answer that comes after the switch says what the tree does not show any more. */
  const wanted = useRef(past);
  wanted.current = past;
  const turns = useRef({ last: 0, from: 0 });
  const projects = useRef(feed?.projects ?? []);
  projects.current = feed?.projects ?? [];
  /** When kalfa was read for the tree, and when an agent last changed its state, with the states then. */
  const times = useRef({ readAt: 0, movedAt: 0, moves: "" });
  useEffect(() => {
    sessions.current = feed?.sessions ?? [];
    const moves = agentMoves(sessions.current);
    if (moves !== times.current.moves) times.current = { ...times.current, moves, movedAt: Date.now() };
  }, [feed]);

  const read = useCallback(
    (refresh: boolean) => {
      const turn = ++turns.current.last;
      core.agents(refresh, past).then(
        (tree) => {
          if (wanted.current !== past || turn < turns.current.from) return;
          times.current.readAt = Date.parse(tree.readAt);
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
    [core, past],
  );

  const took = useCallback(
    (change: AgentChange, gone: boolean) => {
      turns.current.from = turns.current.last + 1;
      last.current = "";
      setState((s) => (s.tree ? { ...s, tree: withChange(s.tree, change, gone, projects.current) } : s));
      read(false);
    },
    [read],
  );

  const open = feed ? [...feed.sessions, ...(feed.finished ?? [])].map((s) => s.id).concat(feed.projects.map((p) => p.name)).join("\n") : null;
  const reads = on && connected && open !== null;
  const none = state.tree === null;
  useEffect(() => {
    if (!reads || !none) return;
    core.knownAgents(past).then(
      (tree) => {
        if (tree && wanted.current === past) setState((s) => (s.tree ? s : { ...s, tree }));
      },
      () => {}, // the read below says what is wrong
    );
  }, [reads, none, core, past]);
  useEffect(() => {
    if (reads) read(false);
  }, [reads, open, works, read]);
  useEffect(() => {
    if (!reads) return;
    const t = setInterval(() => readDue(sessions.current, times.current, Date.now()) && read(false), lookEvery);
    return () => clearInterval(t);
  }, [reads, read]);

  return { ...state, read, took };
}
