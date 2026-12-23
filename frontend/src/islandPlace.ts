/** Where the island is when it is open, and the way of a question's light to it. No DOM, no React. */

import type { Point, Size } from "./popup";

export interface Box extends Point, Size {}

/** The black shape: its box in the window, and how round its corners are. */
export interface Shape extends Box {
  radius: number;
}

/** How far the open island stays from the window's edges. */
const margin = 12;
const roundest = 28;

/** The shape at rest, which is the pill. Its fields go one by one, since a spread takes none from a DOMRect. */
export const pillShape = ({ x, y, width, height }: Box): Shape => ({ x, y, width, height, radius: height / 2 });

/**
 * The shape round what is open in it: it hangs from the pill's top, about its
 * middle, and moves in where the window ends. It stands on whole pixels, since
 * its edge is a line of one.
 */
export function openShape(pill: Box, face: Size, room: number): Shape {
  const middle = pill.x + pill.width / 2;
  const x = Math.round(Math.max(margin, Math.min(middle - face.width / 2, room - margin - face.width)));
  return { x, y: pill.y, width: face.width, height: face.height, radius: Math.min(roundest, face.height / 2) };
}

/** How far the line runs from the corner that it takes. */
const bend = 10;

/**
 * The way of the light from a row at a side of the window to the island: out of
 * the row, along the well's edge and round its corner, and up into the pill.
 * Null when there is no such way: the row is not in its list's view, or it lies
 * in the well.
 */
export function lightPath(row: Box, list: Box, well: Box & { radius: number }, pill: Box): string | null {
  const y = row.y + row.height / 2;
  if (row.height === 0 || y < list.y || y > list.y + list.height) return null;
  const left = row.x + row.width <= well.x + 1;
  if (!left && row.x < well.x + well.width - 1) return null;
  const right = well.x + well.width;
  // From a side to the well's edge, then on in the direction of the other side.
  const [start, edge, on] = left ? [row.x + row.width, well.x, 1] : [row.x, right, -1];
  const r = well.radius;
  const end = pill.x + (left ? Math.min(40, pill.width / 2) : pill.width - Math.min(40, pill.width / 2));
  const up = y - bend > well.y + r;
  const along = up ? `H${edge - on * 6}Q${edge} ${y} ${edge} ${y - bend}V${well.y + r}` : `H${edge}V${well.y + r}`;
  return `M${start} ${y}${along}A${r} ${r} 0 0 ${left ? 1 : 0} ${edge + on * r} ${well.y}H${end - on * bend}Q${end} ${well.y} ${end} ${pill.y + pill.height}`;
}
