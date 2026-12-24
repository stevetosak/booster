/**
 * Where the boxes of the map stand. Each Agent is a block of rows, with its box
 * at the left and what hangs from it to the right; the blocks fill columns in
 * the tree's order. No DOM, no React.
 */

import type { Box } from "./islandPlace";
import type { Size } from "./popup";

interface Branch {
  id: string;
  kids: readonly Branch[];
}

export interface Tree extends Branch {
  name: string;
  /** It is a name at the foot. */
  quiet: boolean;
}

/** The room of the map: all under the strip. The dock stays in its corner, and with the side folded it is a column. */
export interface MapRoom extends Size {
  dock: { width: number; column: boolean };
}

export interface MapPlaces {
  boxes: ReadonlyMap<string, Box>;
  /** The free ways between the boxes, where a thread can run. */
  lanes: { xs: readonly number[]; ys: readonly number[] };
  /** How high all of it is. */
  height: number;
  /** It is higher than its room, so it scrolls, above the dock. */
  scrolls: boolean;
  /** A box has a second line. */
  roomy: boolean;
}

/** What stays free at the top for the title, at the foot for the dock, and at the sides. */
const top = 44;
export const foot = 58;
const edge = 26;
/** The room of a thread between two columns. */
const lane = 26;
const box = { least: 176, good: 260, most: 324, height: 48 };
const headHeight = 50;
/** From a row to the next one; in the lowest a box is 24 px high. */
const row = { least: 32, most: 76 };
/** The room between two boxes above each other. */
const between = 8;
/** The least height of a box with two lines. */
const twoLines = 37;
const quietHeight = 28;
const mostColumns = 4;
/** The room after a block, in rows. */
const pause = 0.5;

const clamp = (v: number, least: number, most: number) => Math.min(most, Math.max(least, v));
const sum = (of: readonly number[]) => of.reduce((n, v) => n + v, 0);

interface Block {
  tree: Tree;
  rows: number;
  /** How many boxes stand beside each other. */
  depth: number;
}

const rowsUnder = (b: Branch): number => Math.max(1, sum(b.kids.map(rowsUnder)));
const depthOf = (b: Branch): number => 1 + Math.max(0, ...b.kids.map(depthOf));
const rowsIn = (column: readonly Block[]) => sum(column.map((b) => b.rows)) + (column.length - 1) * pause;

/** Every way to split a list in its order into so many parts. */
function splits<T>(list: readonly T[], parts: number): T[][][] {
  if (parts === 1) return [[[...list]]];
  return Array.from({ length: list.length - parts + 1 }, (_, i) => i + 1).flatMap((n) => splits(list.slice(n), parts - 1).map((rest) => [list.slice(0, n), ...rest]));
}

interface Columns {
  columns: Block[][];
  depths: number[];
  rows: number;
  /** How wide a box is. */
  own: number;
}

/**
 * The columns in which the rows get the most height and the boxes a good
 * width, and of those that are as good the ones with the fewest rows. One
 * column always fits.
 */
function columnsOf(blocks: readonly Block[], width: number, height: number, bend: number): Columns {
  const all = Array.from({ length: Math.min(mostColumns, blocks.length) }, (_, i) => splits(blocks, i + 1)).flat();
  const measured = all.map((columns): Columns => {
    const depths = columns.map((c) => Math.max(...c.map((b) => b.depth)));
    return { columns, depths, rows: Math.max(...columns.map(rowsIn)), own: Math.floor(Math.min(box.most, (width - roomBetween(depths, bend)) / sum(depths))) };
  });
  const goodness = ({ rows, own }: Columns) => Math.min(1, height / rows / row.most) * Math.min(1, own / box.good);
  return measured
    .filter((c) => c.columns.length === 1 || c.own >= box.least)
    .reduce((best, one) => (goodness(one) > goodness(best) || (goodness(one) === goodness(best) && one.rows < best.rows) ? one : best));
}

/** The room between the boxes of a row, over all columns. */
const roomBetween = (depths: readonly number[], bend: number) => (sum(depths) - depths.length) * bend + (depths.length - 1) * (bend + lane);

/** The Agents with no session as lines of names, each beside the other as far as they fit. */
function quietLines(quiet: readonly Tree[], width: number): { id: string; x: number; line: number; width: number }[] {
  let [x, line] = [0, 0];
  return quiet.map(({ id, name }) => {
    const own = Math.min(width, 46 + name.length * 7.2);
    if (x > 0 && x + own > width) [x, line] = [0, line + 1];
    const at = { id, x, line, width: own };
    x += own + 6;
    return at;
  });
}

export function mapPlaces(trees: readonly Tree[], room: MapRoom): MapPlaces {
  const left = room.dock.column ? Math.max(edge, room.dock.width + between) : edge;
  const width = room.width - left - edge;
  const bend = clamp(Math.round(room.width * 0.034), 40, 66);
  const quiet = trees.filter((t) => t.quiet);
  const blocks = trees.filter((t) => !t.quiet).map((tree): Block => ({ tree, rows: rowsUnder(tree), depth: depthOf(tree) }));
  const beside = quietLines(quiet, room.width - room.dock.width - edge);
  const more = Math.max(0, ...beside.map((q) => q.line)) * quietHeight;
  const free = room.height - top - foot - more;
  const boxes = new Map<string, Box>();
  const lanes = { xs: [] as number[], ys: [] as number[] };

  let scrolls = false;
  let roomy = true;
  let end = top;
  if (blocks.length > 0) {
    const { columns, depths, rows, own } = columnsOf(blocks, width, free, bend);
    const pitch = clamp(free / rows, row.least, row.most);
    scrolls = rows * pitch > free + 1;
    const height = Math.floor(Math.min(box.height, pitch - between));
    roomy = height >= twoLines;
    const wide = (depth: number) => depth * own + (depth - 1) * bend;
    const spare = (width - sum(depths) * own - roomBetween(depths, bend)) / (columns.length + 1);
    end = top + rows * pitch;

    /** Puts a branch and all that hangs from it, and answers with the middle of its box. */
    const put = (b: Branch, x: number, y: number, isHead: boolean): number => {
      let at = y;
      const middles = b.kids.map((kid) => {
        const middle = put(kid, x + own + bend, at, false);
        at += rowsUnder(kid) * pitch;
        return middle;
      });
      const middle = middles.length > 0 ? (middles[0] + middles[middles.length - 1]) / 2 : y + pitch / 2;
      const high = isHead ? Math.floor(Math.min(headHeight, pitch * (1 + pause) - between)) : height;
      boxes.set(b.id, { x, y: Math.round(middle - high / 2), width: own, height: high });
      lanes.ys.push(y);
      return middle;
    };

    let x = left + spare;
    lanes.xs.push(x - 15);
    columns.forEach((column, i) => {
      const last = i === columns.length - 1;
      let y = top + Math.max(0, (Math.max(free, rows * pitch) - rowsIn(column) * pitch) / 2);
      for (let level = 1; level < depths[i]; level++) lanes.xs.push(x + level * (own + bend) - bend / 2);
      for (const { tree, rows } of column) {
        lanes.ys.push(y - (pitch * pause) / 2);
        put(tree, x, y, true);
        y += rows * pitch;
        lanes.ys.push(y + (pitch * pause) / 2);
        y += pitch * pause;
      }
      const right = x + wide(depths[i]);
      x = right + bend + lane + spare;
      lanes.xs.push(last ? right + 15 : x - (bend + lane) / 2);
    });
  }

  const listed = scrolls ? quietLines(quiet, width) : beside;
  const lines = quiet.length > 0 ? Math.max(...listed.map((q) => q.line)) + 1 : 0;
  const height = scrolls ? end + lines * quietHeight + between : room.height;
  const [x, y] = scrolls ? [left, end] : [Math.max(left, room.dock.width), room.height - foot + 19 - more];
  for (const q of listed) boxes.set(q.id, { x: x + q.x, y: y + q.line * quietHeight, width: q.width, height: quietHeight });
  return { boxes, lanes, height, scrolls, roomy };
}

export type Direction = "Up" | "Down" | "Left" | "Right";

/** The next box in a direction, for the arrow keys: near, and rather straight on than aside; null at the end. */
export function boxTowards(boxes: ReadonlyMap<string, Box>, from: string, direction: Direction): string | null {
  const start = boxes.get(from);
  if (!start) return null;
  const middle = (b: Box) => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 });
  const [at, sideways] = [middle(start), direction === "Left" || direction === "Right"];
  const ahead = direction === "Down" || direction === "Right" ? 1 : -1;
  const far = [...boxes].flatMap(([id, b]) => {
    const to = middle(b);
    const [on, aside] = sideways ? [(to.x - at.x) * ahead, Math.abs(to.y - at.y)] : [(to.y - at.y) * ahead, Math.abs(to.x - at.x)];
    return id !== from && on > (sideways ? start.width / 2 : 4) ? [{ id, cost: on + aside * 2.5 }] : [];
  });
  return far.reduce<(typeof far)[number] | null>((best, one) => (!best || one.cost < best.cost ? one : best), null)?.id ?? null;
}
