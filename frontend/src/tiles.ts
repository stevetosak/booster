/** Where a key leads in tiles that stand in lines. No DOM, no React. */

/** Where a tile stands on the screen. */
export interface Place {
  left: number;
  top: number;
  width: number;
}

/**
 * The next tile, or null for a key that moves nothing. Right and Left go along
 * the tiles and on to the next line, Down and Up to the nearest one of the line
 * there, and the way goes round. -1 is none of them. With a field above them it
 * lies on that way, and there Right and Left are the text's own.
 */
export function nextTile(key: string, at: number, places: readonly Place[], field = false): number | null {
  const n = places.length;
  const forth = key === "ArrowRight" || key === "ArrowDown";
  const along = key === "ArrowRight" || key === "ArrowLeft";
  if (n === 0 || !(forth || along || key === "ArrowUp")) return null;
  if (at < 0) return field && along ? null : forth ? 0 : n - 1;
  const step = forth ? 1 : -1;
  if (along) return places[at + step] ? at + step : field ? -1 : (at + step + n) % n;
  const lines = linesOf(places);
  const line = lines[lines.findIndex((l) => l.includes(at)) + step] ?? (field ? [] : lines[forth ? 0 : lines.length - 1]);
  const middle = (i: number) => places[i].left + places[i].width / 2;
  const far = (i: number) => Math.abs(middle(i) - middle(at));
  return line.reduce((best, i) => (best < 0 || far(i) < far(best) ? i : best), -1);
}

/** The tiles of each line: one that does not stand right of the one before it begins the next. */
function linesOf(places: readonly Place[]): number[][] {
  const lines: number[][] = [];
  places.forEach(({ left, top }, i) => {
    const before = places[i - 1];
    if (before && top === before.top && left > before.left) lines[lines.length - 1].push(i);
    else lines.push([i]);
  });
  return lines;
}
