/**
 * The lights of the map. A light is a few small round pictures that the web
 * view moves by itself, along places that are counted before it sets out: many
 * can run at once, and each stays even while the page is busy. The light of
 * motion.ts is one line with an even tail, which the page draws.
 */

import type { Point } from "./popup";

/** The time from one place to the next, in ms: WebKitGTK shows about 48 pictures a second. */
export const beat = 1000 / 48;

export type Ease = (t: number) => number;
export const soft: Ease = (t) => (t < 0.5 ? 2 * t * t : 1 - (2 - 2 * t) ** 2 / 2);
export const even: Ease = (t) => t;

let probe: SVGPathElement | undefined;
const pathOf = (d: string): SVGPathElement => {
  probe ??= document.createElementNS("http://www.w3.org/2000/svg", "path");
  probe.setAttribute("d", d);
  return probe;
};

export const lengthOf = (d: string): number => pathOf(d).getTotalLength();

/** The places on a way, one for each beat of the time that it takes. */
export function placesOn(d: string, time: number, ease: Ease, back = false): Point[] {
  const path = pathOf(d);
  const long = path.getTotalLength();
  const steps = Math.max(3, Math.round(time / beat));
  return Array.from({ length: steps + 1 }, (_, i) => path.getPointAtLength(long * (back ? 1 - ease(i / steps) : ease(i / steps))));
}

/** The direction at each place, in radians, with no jump from one to the next. */
export function turnsAt(places: readonly Point[]): number[] {
  let turn = 0;
  return places.map((_, i) => {
    const [before, after] = [places[Math.max(0, i - 1)], places[Math.min(places.length - 1, i + 1)]];
    const at = Math.atan2(after.y - before.y, after.x - before.x);
    turn += Math.atan2(Math.sin(at - turn), Math.cos(at - turn));
    return turn;
  });
}

export interface Flight {
  colour: string;
  /** How long it takes and when it sets out, in ms. */
  time: number;
  delay?: number;
  /** How wide its head is, in px. */
  size?: number;
  /** How many streaks follow the head, and how long after each other, in ms. */
  tail?: number;
  gap?: number;
  ease?: Ease;
  /** From the end of the way to its beginning. */
  back?: boolean;
}

/** Sends a light along a way: a round head, and soft streaks behind it that turn with the way and lie over each other where it is fastest. */
export function flyLight(place: HTMLElement, d: string, { colour, time, delay = 0, size = 20, tail = 4, gap = 24, ease = soft, back }: Flight): void {
  const places = placesOn(d, time, ease, back);
  const end = places.length - 1;
  const turns = turnsAt(places);
  const fastest = Math.max(...places.slice(1).map((p, i) => Math.hypot(p.x - places[i].x, p.y - places[i].y))) / (time / end);
  const long = Math.max(size, fastest * gap * 1.7);
  for (let k = 0; k <= tail; k++) {
    const isHead = k === 0;
    const [width, height] = isHead ? [size, size] : [long, size * (0.62 - 0.07 * k)];
    const strong = isHead ? 1 : 0.85 * (1 - (k - 1) / tail);
    const light = document.createElement("i");
    light.className = isHead ? "map-spark" : "map-streak";
    light.style.cssText = `width:${width}px;height:${height}px;--light:${colour}`;
    place.append(light);
    const steps = places.map((p, i) => ({
      transform: `translate(${(p.x - width / 2).toFixed(1)}px, ${(p.y - height / 2).toFixed(1)}px)${isHead ? "" : ` rotate(${turns[i].toFixed(3)}rad)`}`,
      opacity: strong * Math.min(1, i / 4, (end - i) / 3),
    }));
    goesAfter(light, light.animate(steps, { duration: time, delay: delay + k * gap, fill: "both" }));
  }
}

/** Takes an element away once its movement is over. */
export function goesAfter(el: Element, run: Animation): void {
  const end = () => el.remove();
  run.finished.then(end, end);
}
