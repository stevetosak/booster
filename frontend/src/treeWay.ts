/** The way of a light along the lines of the Agents tree. No DOM, no React. */

import type { Box } from "./islandPlace";
import type { Point } from "./popup";

/** A session where the lines of the tree meet it. */
export interface Stop {
  mark: Box;
  /** The x of the line that it hangs from; none for a header, under which the first line begins. */
  line?: number;
}

/** How far a light stays from a mark. */
const gap = 3;

const middle = ({ mark }: Stop): number => mark.y + mark.height / 2;

/**
 * The corners of the way from a session up to one over it. The stops begin
 * with the first and end with the other; between them stands the heading that
 * the way goes through. One that hangs from the same line is reached along it.
 */
export function wayUp(stops: readonly Stop[]): Point[] {
  const [first, ...rest] = stops;
  const points = [{ x: first.mark.x - gap, y: middle(first) }, { x: first.line!, y: middle(first) }];
  for (const [i, stop] of rest.entries()) {
    const line = stops[i].line!;
    if (stop.line === line) points.push({ x: line, y: middle(stop) }, { x: stop.mark.x - gap, y: middle(stop) });
    else if (i === rest.length - 1) points.push({ x: line, y: stop.mark.y + stop.mark.height + gap });
    else points.push({ x: line, y: middle(stop) }, { x: stop.line!, y: middle(stop) });
  }
  return points;
}

/** A line through the points, with round corners. */
export function roundPath(points: readonly Point[], bend: number): string {
  const towards = (from: Point, to: Point, far: number): Point => {
    const long = Math.hypot(to.x - from.x, to.y - from.y);
    const share = long === 0 ? 0 : Math.min(far, long / 2) / long;
    return { x: from.x + (to.x - from.x) * share, y: from.y + (to.y - from.y) * share };
  };
  const corners = points.slice(1, -1).map((p, i) => {
    const [into, out] = [towards(p, points[i], bend), towards(p, points[i + 2], bend)];
    return `L${into.x} ${into.y}Q${p.x} ${p.y} ${out.x} ${out.y}`;
  });
  const end = points[points.length - 1];
  return `M${points[0].x} ${points[0].y}${corners.join("")}L${end.x} ${end.y}`;
}
