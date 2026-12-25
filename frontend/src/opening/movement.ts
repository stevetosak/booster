/** What the opening's movement is worked out with: curves over time and ways through the window. Times are in ms. No DOM. */

import type { Point } from "../popup";

/** 0 up to a, 1 from b on, and a soft way between them. */
export function smooth(a: number, b: number, t: number): number {
  const u = Math.min(1, Math.max(0, (t - a) / (b - a)));
  return u * u * (3 - 2 * u);
}

/** The soft curve through some moments, each a time and a value. It rests before the first one and after the last. */
export function through(...moments: [time: number, value: number][]): (t: number) => number {
  return (t) => {
    const next = moments.findIndex(([time]) => t <= time);
    if (next < 0) return moments[moments.length - 1][1];
    if (next === 0) return moments[0][1];
    const [[from, was], [to, is]] = [moments[next - 1], moments[next]];
    return was + (is - was) * smooth(from, to, t);
  };
}

/** One stroke of the bell. */
export interface Stroke {
  /** From when to when the bell closes, which drives it on. */
  closes: [from: number, to: number];
  /** How long it glides after that: after this time a third of its speed is left. */
  glides: number;
  ends: number;
  /** Over this last part it comes to rest. */
  lands: number;
}

/** How far a stroke has carried it, from 0 to 1. */
export function stroke({ closes: [from, to], glides, ends, lands }: Stroke): (t: number) => number {
  const step = 4;
  const way = [0];
  for (let t = 0; t < ends; t += step) {
    const speed = smooth(from, to, t) * Math.exp(-Math.max(0, t - to) / glides) * (1 - smooth(ends - lands, ends, t));
    way.push(way[way.length - 1] + speed);
  }
  const all = way[way.length - 1];
  return (t) => {
    const at = Math.min(way.length - 1, Math.max(0, t / step));
    const before = Math.min(way.length - 2, Math.floor(at));
    return (way[before] + (way[before + 1] - way[before]) * (at - before)) / all;
  };
}

/** The way from a to d that leaves towards b and comes from c, for a part of it from 0 to 1. */
export function wayOf(a: Point, b: Point, c: Point, d: Point): (part: number) => Point {
  return (t) => {
    const at = (k: keyof Point) => (1 - t) ** 3 * a[k] + 3 * (1 - t) ** 2 * t * b[k] + 3 * (1 - t) * t * t * c[k] + t ** 3 * d[k];
    return { x: at("x"), y: at("y") };
  };
}

/** The part of its way that something has gone at a part of its time, with the curve of the styles' cubic-bezier(x1, y1, x2, y2). */
export function eased(x1: number, y1: number, x2: number, y2: number): (time: number) => number {
  const at = (a: number, b: number, t: number) => 3 * a * t * (1 - t) ** 2 + 3 * b * t * t * (1 - t) + t ** 3;
  return (time) => {
    let [low, high] = [0, 1];
    for (let i = 0; i < 30; i++) {
      const t = (low + high) / 2;
      if (at(x1, x2, t) < time) low = t;
      else high = t;
    }
    return at(y1, y2, high);
  };
}

const degrees = 180 / Math.PI;

/** Where a way leads at a part of it, in degrees from straight up, clockwise. */
export function headingOf(way: (part: number) => Point, part: number): number {
  const [a, b] = [way(Math.max(0, part - 0.02)), way(Math.min(1, part + 0.02))];
  return Math.atan2(b.x - a.x, a.y - b.y) * degrees;
}

/** A step of so many px from a point in a direction, in degrees from straight up. */
export function towards({ x, y }: Point, direction: number, far: number): Point {
  return { x: x + Math.sin(direction / degrees) * far, y: y - Math.cos(direction / degrees) * far };
}

/** The moments from 0 to an end, about so far from each other. */
export function moments(end: number, apart: number): number[] {
  const count = Math.round(end / apart);
  return Array.from({ length: count + 1 }, (_, i) => (end * i) / count);
}

/** A movement in small straight steps between its moments, which the graphics card plays with no help of the page. */
export function inSteps(times: number[], transform: (t: number) => string): Keyframe[] {
  const end = times[times.length - 1];
  return times.map((t) => ({ transform: transform(t), offset: t / end, easing: "linear" }));
}
