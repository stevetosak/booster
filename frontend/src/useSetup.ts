import { useCallback, useEffect, useRef, useState } from "react";
import type { Core, Feed, SetupState } from "./core";
import { asksShell, hasTool, missingTools } from "./setup";

/** How often a missing tool is looked for while the window has the focus, for an install in booster's own shell. */
const lookEvery = 4_000;

export interface SetupView {
  /** None before the first answer. */
  state: SetupState | null;
  error: string;
  /** A read that asks the login shell too runs now. */
  looking: boolean;
  /** Reads all of it again, with the login shell's PATH. */
  look(): void;
  again(): Promise<void>;
  skip(step: string, skipped: boolean): Promise<void>;
}

type SetupCore = Pick<Core, "setup" | "skipSetupStep">;

/** What the steps follow from in the feed: when it changes, they are read again. */
export const setupMoves = (feed: Feed | null): string =>
  JSON.stringify([feed?.projects.map((p) => p.name), feed?.offers?.map((o) => [o.key, !!o.away]), feed?.sessions.map((s) => s.id)]);

/** The state of the first setup while its page shows. onKalfa runs when kalfa comes to a machine that had none. */
export function useSetup(core: SetupCore, on: boolean, feed: Feed | null, onKalfa: () => void): SetupView {
  const [state, setState] = useState<SetupState | null>(null);
  const [error, setError] = useState("");
  const [looks, setLooks] = useState(0);
  const asked = useRef(0);
  const taken = useRef(0);
  const before = useRef<SetupState | null>(null);
  const told = useRef(onKalfa);
  told.current = onKalfa;

  const read = useCallback(
    async (renew: boolean) => {
      const turn = ++asked.current;
      try {
        const next = await core.setup(renew);
        if (turn < taken.current) return;
        taken.current = turn;
        const was = before.current;
        before.current = next;
        setState((s) => (JSON.stringify(s) === JSON.stringify(next) ? s : next));
        setError("");
        if (was && !hasTool(was, "kalfa") && hasTool(next, "kalfa")) told.current();
      } catch (e) {
        if (turn >= taken.current) setError(e instanceof Error ? e.message : String(e));
      }
    },
    [core],
  );
  const look = useCallback(() => {
    setLooks((n) => n + 1);
    void read(true).finally(() => setLooks((n) => n - 1));
  }, [read]);

  const moves = on ? setupMoves(feed) : "";
  useEffect(() => {
    if (on) void read(false);
  }, [on, moves, read]);
  useEffect(() => {
    if (!on) return;
    look();
    window.addEventListener("focus", look);
    return () => window.removeEventListener("focus", look);
  }, [on, look]);
  const missing = on && missingTools(state).length > 0;
  useEffect(() => {
    if (!missing) return;
    let turn = 0;
    let reads = false;
    const timer = setInterval(() => {
      if (reads || !document.hasFocus()) return;
      reads = true;
      void read(asksShell(before.current, ++turn)).finally(() => (reads = false));
    }, lookEvery);
    return () => clearInterval(timer);
  }, [missing, read]);

  const skip = useCallback(
    async (step: string, skipped: boolean) => {
      await core.skipSetupStep(step, skipped);
      await read(false);
    },
    [core, read],
  );
  const again = useCallback(() => read(false), [read]);
  return { state, error, looking: looks > 0, look, again, skip };
}
