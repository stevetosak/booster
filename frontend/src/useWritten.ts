import { useEffect, useState } from "react";
import type { Core, Session, WrittenHere } from "./core";
import { writesOf } from "./written";

/**
 * What the agents wrote in the checkout on the screen, while a view shows it:
 * read again when an agent writes, and when the files that the window knows
 * change, since one that is gone leaves the order. Null until the core sent it.
 */
export function useWritten(core: Core, at: { project: string; dir: string } | null, sessions: readonly Session[], changes: unknown, entries: unknown): WrittenHere | null {
  const [read, setRead] = useState<{ dir: string; here: WrittenHere } | null>(null);
  const writes = writesOf(sessions);
  useEffect(() => {
    if (!at) return;
    let alive = true;
    core.written(at.project, at.dir).then(
      (here) => alive && setRead({ dir: at.dir, here }),
      (e: unknown) => console.warn("the written files:", e), // the views work without the marks
    );
    return () => {
      alive = false;
    };
  }, [core, at?.project, at?.dir, writes, changes, entries]);
  return read && read.dir === at?.dir ? read.here : null;
}
