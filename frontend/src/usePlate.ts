import { useCallback, useLayoutEffect, useRef, type PointerEvent, type RefObject } from "react";
import { isCalm } from "./motion";

/** The row of the place or of the session on the screen. */
const chosen = ':is(.gh, .gr, .gsub).here, .row[aria-current="true"]';

/** How long after a release its click has changed the screen at the latest, in ms. */
const clickTakes = 300;

/** Brings the one plate of a list to an element of it. It stands in there, below the words, so it stays with the element whatever happens to the list. */
function useOnePlate(): (to: HTMLElement | null) => void {
  const plate = useRef<HTMLElement | null>(null);
  const way = useRef<Animation | null>(null);
  return useCallback((to) => {
    const el = (plate.current ??= newPlate());
    if (el.parentElement === to) return;
    const from = el.isConnected ? el.getBoundingClientRect() : null; // where it is now, also on its way
    way.current?.cancel();
    el.remove();
    if (!to) return;
    to.prepend(el);
    if (from && !isCalm()) way.current = moveFrom(from, el);
  }, []);
}

/** The plate of the chosen tile (MarkTiles.tsx), which goes to the next one. */
export function useTilePlate(tiles: RefObject<HTMLElement>): void {
  const goTo = useOnePlate();
  useLayoutEffect(() => goTo(tiles.current?.querySelector<HTMLElement>('.mark-tile[aria-current="true"]') ?? null));
}

/**
 * The plate of the chosen row, which goes to the next one. What this returns is
 * for the presses in the list: the plate leaves with the press, before the
 * click changes the session, and goes back when no click comes of it.
 */
export function usePlate(list: RefObject<HTMLElement>): (press: PointerEvent) => void {
  const goTo = useOnePlate();
  /** From a press until its click is over, the plate is where the press sent it. */
  const pressed = useRef(false);
  const over = useRef<ReturnType<typeof setTimeout>>();

  const settle = useCallback(() => {
    if (!pressed.current) goTo(list.current?.querySelector<HTMLElement>(chosen) ?? null);
  }, [goTo, list]);
  useLayoutEffect(settle);

  return useCallback(
    (press) => {
      const row = press.button === 0 ? rowAt(press.target as Element) : null;
      if (!row) return;
      clearTimeout(over.current);
      pressed.current = true;
      goTo(row);
      const ends = new AbortController();
      const release = () => {
        ends.abort();
        over.current = setTimeout(() => {
          pressed.current = false;
          settle();
        }, clickTakes);
      };
      for (const end of ["pointerup", "pointercancel"]) addEventListener(end, release, { signal: ends.signal });
    },
    [goTo, settle],
  );
}

/** The row that a click there chooses; none where a click does something else, as on a finished session. */
function rowAt(target: Element): HTMLElement | null {
  const button = target.closest<HTMLElement>("[data-nav]");
  const row = button?.closest<HTMLElement>(".gh") ?? button;
  return row?.matches("[data-session]:not([data-finished]), .row") ? row : null;
}

function newPlate(): HTMLElement {
  const el = document.createElement("i");
  el.className = "plate";
  el.setAttribute("aria-hidden", "true");
  return el;
}

/**
 * Brings the plate from where it was to its new place, as one piece on one curve.
 * WebKit moves it without the page, which is busy with the next session's
 * terminal at that moment. It does so only for a transform and a cubic-bezier,
 * and it keeps the curve only where the keyframe has it.
 */
function moveFrom(from: DOMRect, plate: HTMLElement): Animation {
  const to = plate.getBoundingClientRect();
  const [right, down] = [from.left - to.left, from.top - to.top];
  const start = { transform: `translate(${right}px, ${down}px) scaleY(${from.height / to.height})`, easing: "cubic-bezier(0.35, 0.3, 0.1, 1)" };
  return plate.animate([start, { transform: "none" }], { duration: Math.min(440, 300 + Math.hypot(right, down) * 0.3) });
}
