import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { isCalm } from "./motion";
import { wayLeft, type Spring } from "./spring";

/** The edge in front is the faster one, so the plate stretches on its way. */
const front: Spring = { stiffness: 340, damping: 30 };
const back: Spring = { stiffness: 170, damping: 24 };
/** When both are at rest, in ms. */
const rests = 760;
/** What one picture counts for at most, in ms: a window that is busy with the next session makes the way longer, and no jump in it. */
const mostStep = 30;

interface Edges {
  top: number;
  bottom: number;
}

/**
 * The plate of the chosen row, which glides to the next one. At rest the row
 * has it as its own ground, so it stays with the row whatever happens to the
 * list; on the way the plate stands in the list by itself, below the rows, and
 * goes to where the row is by then.
 */
export function usePlate(list: RefObject<HTMLElement>, plate: RefObject<HTMLElement>): void {
  const chosen = useRef<HTMLElement | null>(null);
  const way = useRef(0);

  useLayoutEffect(() => {
    const [root, el] = [list.current, plate.current];
    if (!root || !el) return;
    const now = chosenIn(root);
    const was = chosen.current;
    if (now === was) return;
    chosen.current = now;
    const glides = root.classList.contains("gliding");
    const from = glides ? edgesOf(el, root) : was?.isConnected ? edgesOf(was, root) : null;
    cancelAnimationFrame(way.current);
    root.classList.remove("gliding");
    if (!now || !from || isCalm()) return;

    const to = edgesOf(now, root);
    const [top, bottom] = [from.top - to.top, from.bottom - to.bottom];
    const down = top < 0;
    let [ms, last] = [0, 0];
    const step = (time: number) => {
      if (last) ms += Math.min(time - last, mostStep);
      last = time;
      if (ms > rests || !now.isConnected) return root.classList.remove("gliding");
      const at = edgesOf(now, root);
      const y = at.top + top * wayLeft(down ? back : front, ms / 1000);
      const end = at.bottom + bottom * wayLeft(down ? front : back, ms / 1000);
      el.style.transform = `translateY(${y.toFixed(2)}px)`;
      el.style.height = `${Math.max(8, end - y).toFixed(2)}px`;
      way.current = requestAnimationFrame(step);
    };
    root.classList.add("gliding");
    step(0);
  });

  useEffect(() => () => cancelAnimationFrame(way.current), []);
}

/** The row of the place or of the session on the screen; a header is one with what stands in it. */
function chosenIn(root: HTMLElement): HTMLElement | null {
  const at = root.querySelector<HTMLElement>('[data-nav][aria-current="true"]');
  return at?.closest<HTMLElement>(".gh") ?? at;
}

/** Where an element is in the list, wherever the list is scrolled to. */
function edgesOf(el: HTMLElement, root: HTMLElement): Edges {
  const shift = root.scrollTop - root.getBoundingClientRect().top;
  const { top, bottom } = el.getBoundingClientRect();
  return { top: top + shift, bottom: bottom + shift };
}
