import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Core, Elsewhere, Session, WorkClick } from "./core";
import { clickKey, goesOn, newEnd, workKey } from "./elsewhere";
import { agentMoves } from "./tree";

const nothing: Elsewhere = { stand: "asking", works: [], clicks: [], problems: [] };

export interface ElsewhereNews {
  state: Elsewhere;
  /** Takes what the core says. */
  take(state: Elsewhere): void;
  /** A click that came to its end while the list did not show it; the window tells of it once. */
  word: WorkClick | null;
  /** The word was told. */
  leave(): void;
}

interface At {
  core: Pick<Core, "lookElsewhere">;
  /** The work that the open list shows, by its key; null while the list is closed. */
  open: string | null;
  sessions: readonly Session[];
  /** Closes the list: the chosen work is here now, or the list is empty. */
  onClose(): void;
}

/**
 * The work of the other machines, and the word on each click. While the list is
 * open it is read again when an agent here changes what it does, since the
 * session of before may have got its answer.
 */
export function useElsewhere({ core, open, sessions, onClose }: At): ElsewhereNews {
  const [state, setState] = useState(nothing);
  const [told, setTold] = useState<ReadonlySet<string>>(new Set());
  const isFirst = useRef(true);
  const take = useCallback((next: Elsewhere) => {
    // What ended before the window opened is no news.
    if (isFirst.current) setTold(new Set(next.clicks.filter((c) => !goesOn(c)).map(clickKey)));
    isFirst.current = false;
    setState(next);
  }, []);
  const tell = useCallback((c: WorkClick) => setTold((s) => new Set(s).add(clickKey(c))), []);

  const isOpen = open !== null;
  const moves = agentMoves(sessions);
  useEffect(() => {
    if (isOpen) core.lookElsewhere().catch(() => {}); // the list stays as it was
  }, [core, isOpen, moves]);

  /** The clicks that had their end when the list opened: their words can still wait, and they do not close it. */
  const before = useRef<ReadonlySet<string>>(new Set());
  const now = useRef(state);
  now.current = state;
  useEffect(() => {
    before.current = new Set(now.current.clicks.filter((c) => !goesOn(c)).map(clickKey));
  }, [isOpen]);

  const shown = useMemo(() => state.clicks.find((c) => workKey(c.work) === open && !goesOn(c) && !told.has(clickKey(c))), [state, open, told]);
  const isEmpty = state.works.length === 0;
  useEffect(() => {
    if (shown?.refused) tell(shown); // it stands beside the work
    if (isOpen && (isEmpty || (shown?.came && !before.current.has(clickKey(shown))))) onClose();
  }, [shown, isOpen, isEmpty, tell, onClose]);

  const word = newEnd(state.clicks, told) ?? null;
  return { state, take, word, leave: useCallback(() => word && tell(word), [word, tell]) };
}
