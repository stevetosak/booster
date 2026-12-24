/** The lines of the map: the curve from a box to one that hangs from it, and the way of a thread between two trees. No DOM, no React. */

import type { Box } from "./islandPlace";
import type { MapPlaces } from "./mapPlaces";
import type { Point } from "./popup";

/** The line of a branch, which leaves its box at the right and comes in at the left. */
export function branchPath(from: Box, to: Box): string {
  const [x1, y1, x2, y2] = [from.x + from.width, from.y + from.height / 2, to.x, to.y + to.height / 2];
  const bend = (x2 - x1) * 0.52;
  return `M${x1} ${y1}C${x1 + bend} ${y1} ${x2 - bend} ${y2} ${x2} ${y2}`;
}

const directions = [
  { x: 1, y: 0 },
  { x: -1, y: 0 },
  { x: 0, y: 1 },
  { x: 0, y: -1 },
] as const;
const [right, left, down, up] = [0, 1, 2, 3];

/** Where a thread leaves a box or comes to it: the point, the direction there, and what it costs in px of way. */
interface Door extends Point {
  towards: number;
  cost: number;
}

interface Line {
  from: Point;
  to: Point;
}

/** How near a thread comes to a box, in px. */
const near = 4;
/** What the way of a thread costs beside its length: a corner, a stretch on another thread, and the way beside a lane. */
const costs = { corner: 70, taken: 400, offLane: 2.2, branches: 260 };

export interface ThreadEnds {
  id: string;
  from: string;
  to: string;
}

/**
 * The corners of each thread's way, the shortest thread first: on the free
 * lanes with few corners, through no box, and not where another one runs. One
 * end can be a name at the foot.
 */
export function threadWays(threads: readonly ThreadEnds[], { boxes, lanes }: Pick<MapPlaces, "boxes" | "lanes">, hasKids: (id: string) => boolean): ReadonlyMap<string, Point[]> {
  const walls = [...boxes.values()].map((b): Box => ({ x: b.x - near, y: b.y - near, width: b.width + 2 * near, height: b.height + 2 * near }));
  const taken: Line[] = [];
  const known = threads.flatMap((t) => {
    const [from, to] = [boxes.get(t.from), boxes.get(t.to)];
    return from && to ? [{ ...t, from, to, asker: t.from, asked: t.to, far: Math.hypot(from.x - to.x, from.y - to.y) }] : [];
  });
  return new Map(
    known
      .sort((a, b) => a.far - b.far)
      .flatMap((t): [string, Point[]][] => {
        const starts = doorsOf(t.from, true, hasKids(t.asker));
        const ends = doorsOf(t.to, false, hasKids(t.asked));
        const way = wayOf(starts, ends, walls, lanes, taken);
        if (way.length < 2) return [];
        for (let i = 1; i < way.length; i++) taken.push({ from: way[i - 1], to: way[i] });
        return [[t.id, way]];
      }),
  );
}

/** The doors of a box. Its branches leave at the right and its own line comes in at the left, so a thread would rather go above or below them. */
function doorsOf(b: Box, leaves: boolean, hasKids: boolean): Door[] {
  const middle = b.y + b.height / 2;
  const out = (direction: number) => (leaves ? direction : direction ^ 1);
  return [
    { x: b.x + b.width + near, y: middle, towards: out(right), cost: hasKids ? costs.branches : 0 },
    { x: b.x - near, y: middle, towards: out(left), cost: costs.branches },
    ...[0.5, 0.22, 0.78].flatMap((at): Door[] => {
      const [x, cost] = [b.x + b.width * at, at === 0.5 ? 0 : 6];
      return [
        { x, y: b.y + b.height + near, towards: out(down), cost },
        { x, y: b.y - near, towards: out(up), cost },
      ];
    }),
  ];
}

/** Whether two stretches of one line share more than an end; a point counts as one of no length. */
const overlap = (a1: number, a2: number, b1: number, b2: number) => Math.max(a1, a2) > Math.min(b1, b2) && Math.min(a1, a2) < Math.max(b1, b2);

/** A search for the cheapest way over the crossings of the lanes and the doors; a step is from a crossing to the next one. */
function wayOf(starts: readonly Door[], ends: readonly Door[], walls: readonly Box[], lanes: MapPlaces["lanes"], taken: readonly Line[]): Point[] {
  const half = (v: number) => Math.round(v * 2) / 2;
  const crossings = (own: readonly number[], doors: readonly number[]) => [...new Set([...own, ...doors].map(half))].sort((a, b) => a - b);
  const doors = [...starts, ...ends];
  const xs = crossings(lanes.xs, doors.map((d) => d.x));
  const ys = crossings(lanes.ys, doors.map((d) => d.y));
  const [freeX, freeY] = [new Set(lanes.xs.map(half)), new Set(lanes.ys.map(half))];
  const keyOf = (i: number, j: number, towards: number) => (i * ys.length + j) * 4 + towards;
  const keyAt = (d: Door) => keyOf(xs.indexOf(half(d.x)), ys.indexOf(half(d.y)), d.towards);
  const pointOf = (key: number): Point => {
    const cell = Math.floor(key / 4);
    return { x: xs[Math.floor(cell / ys.length)], y: ys[cell % ys.length] };
  };
  const blocked = (a: Point, b: Point) => walls.some((w) => overlap(a.x, b.x, w.x + 0.5, w.x + w.width - 0.5) && overlap(a.y, b.y, w.y + 0.5, w.y + w.height - 0.5));
  const isTaken = (a: Point, b: Point) =>
    taken.some(({ from, to }) =>
      from.x === to.x ? a.x === b.x && Math.abs(a.x - from.x) < 5 && overlap(a.y, b.y, from.y, to.y) : a.y === b.y && Math.abs(a.y - from.y) < 5 && overlap(a.x, b.x, from.x, to.x),
    );

  const best = new Map<number, number>();
  const cameFrom = new Map<number, number | null>();
  /** What the search goes on from, the cheapest last. */
  const open: { key: number; cost: number }[] = [];
  const reach = (key: number, cost: number, from: number | null) => {
    if (cost >= (best.get(key) ?? Infinity)) return;
    best.set(key, cost);
    cameFrom.set(key, from);
    let [low, high] = [0, open.length];
    while (low < high) {
      const middle = (low + high) >> 1;
      if (open[middle].cost > cost) low = middle + 1;
      else high = middle;
    }
    open.splice(low, 0, { key, cost });
  };
  for (const d of starts) reach(keyAt(d), d.cost, null);
  const goals = new Map(ends.map((d) => [keyAt(d), d.cost]));

  let found: { key: number; cost: number } | null = null;
  for (let next = open.pop(); next && next.cost < (found?.cost ?? Infinity); next = open.pop()) {
    const { key, cost } = next;
    if (cost > best.get(key)!) continue;
    const goal = goals.get(key);
    if (goal !== undefined && cost + goal < (found?.cost ?? Infinity)) found = { key, cost: cost + goal };
    const [cell, towards] = [Math.floor(key / 4), key % 4];
    const [i, j] = [Math.floor(cell / ys.length), cell % ys.length];
    for (const [d, step] of directions.entries()) {
      if (d === (towards ^ 1)) continue; // back
      const [a, b] = [i + step.x, j + step.y];
      if (a < 0 || b < 0 || a >= xs.length || b >= ys.length) continue;
      const [from, to] = [pointOf(key), { x: xs[a], y: ys[b] }];
      if (blocked(from, to)) continue;
      const onLane = step.x !== 0 ? freeY.has(from.y) : freeX.has(from.x);
      const long = Math.abs(to.x - from.x) + Math.abs(to.y - from.y);
      reach(keyOf(a, b, d), cost + long * (onLane ? 1 : costs.offLane) + (d === towards ? 0 : costs.corner) + (isTaken(from, to) ? costs.taken : 0), key);
    }
  }

  const way: Point[] = [];
  for (let key: number | null | undefined = found?.key; key !== undefined && key !== null; key = cameFrom.get(key)) way.unshift(pointOf(key));
  return way.filter((p, i) => i === 0 || i === way.length - 1 || (way[i - 1].x !== way[i + 1].x && way[i - 1].y !== way[i + 1].y));
}

/** How wide the head of an arrow is on each side, in px. */
const barb = 4.5;

/** The head of an arrow at the end of a way. */
export function arrowPath(way: readonly Point[]): string {
  const [before, end] = way.slice(-2);
  const [dx, dy] = [Math.sign(end.x - before.x) * barb, Math.sign(end.y - before.y) * barb];
  return dx !== 0 ? `M${end.x - dx} ${end.y - barb}L${end.x} ${end.y}L${end.x - dx} ${end.y + barb}` : `M${end.x - barb} ${end.y - dy}L${end.x} ${end.y}L${end.x + barb} ${end.y - dy}`;
}
