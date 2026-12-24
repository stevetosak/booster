import { useCallback, useEffect, useRef, useState, type FocusEvent, type PointerEvent, type RefObject } from "react";

/** How long the pointer rests on a row of a list before its card opens, in ms; from one card to the next there is no wait. */
const restInList = 350;

/** The row whose card shows: its key, and the row itself, which moves when one above it comes or goes. */
export interface CardAt {
  key: string;
  row: HTMLElement;
}

/**
 * Which row of a tree or a list shows its card: the one under the pointer once
 * it rests there, or the one that the keyboard focuses. A press, a key, a scroll
 * and the end of the hover or the focus close it. Rows carry their key in data-card.
 */
export function useHoverCard(root: RefObject<HTMLElement | null>, restFor = restInList) {
  const [at, setAt] = useState<CardAt | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  /** The row under the pointer, also while its card is not open. */
  const over = useRef<string | null>(null);

  const open = useCallback((row: HTMLElement) => setAt({ key: row.dataset.card!, row }), []);
  const close = useCallback(() => {
    clearTimeout(timer.current);
    setAt(null);
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);

  // The rows move under a card that stays, so a scroll closes it. So does a key: it
  // can open something over the rows, and one that focuses another row opens its card.
  const showing = at !== null;
  useEffect(() => {
    const el = root.current;
    if (!el || !showing) return;
    el.addEventListener("scroll", close, { passive: true, capture: true }); // also of a list inside it
    window.addEventListener("blur", close);
    window.addEventListener("keydown", close, true);
    return () => {
      el.removeEventListener("scroll", close, { capture: true });
      window.removeEventListener("blur", close);
      window.removeEventListener("keydown", close, true);
    };
  }, [root, showing, close]);

  const rowOf = (target: EventTarget) => (target as Element).closest<HTMLElement>("[data-card]");

  return {
    at,
    close,
    handlers: {
      onPointerOver(ev: PointerEvent) {
        const row = rowOf(ev.target);
        const key = row?.dataset.card ?? null;
        if (key === over.current) return;
        over.current = key;
        clearTimeout(timer.current);
        if (!row) setAt(null);
        else if (showing) open(row);
        else timer.current = setTimeout(() => open(row), restFor);
      },
      onPointerLeave() {
        over.current = null;
        close();
      },
      onPointerDown: close,
      onFocus(ev: FocusEvent) {
        const row = rowOf(ev.target);
        if (row && ev.target.matches(":focus-visible")) open(row);
        else close();
      },
      onBlur: close,
    },
  };
}
