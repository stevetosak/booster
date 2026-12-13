/** Where things are on the Board: the card next to another one, and the chips that fit. No DOM, no React. */

export interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export type Arrow = "ArrowUp" | "ArrowDown" | "ArrowLeft" | "ArrowRight";
export const isArrow = (key: string): key is Arrow => ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(key);

const middle = (b: Box) => (b.top + b.bottom) / 2;

/**
 * The one next to a box in a direction, as the eye finds it: up and down in the
 * same column, and to a side the nearest in height of the column there.
 * Undefined where nothing is.
 */
export function beside<T extends { box: Box }>(from: Box, others: readonly T[], key: Arrow): T | undefined {
  const best = (list: readonly T[], far: (b: Box) => number) => list.reduce<T | undefined>((a, x) => (a && far(a.box) <= far(x.box) ? a : x), undefined);
  if (key === "ArrowDown" || key === "ArrowUp") {
    const line = others.filter(({ box }) => box.left < from.right - 4 && box.right > from.left + 4);
    return key === "ArrowDown" ? best(line.filter(({ box }) => box.top >= from.bottom - 2), (b) => b.top) : best(line.filter(({ box }) => box.bottom <= from.top + 2), (b) => -b.bottom);
  }
  const right = key === "ArrowRight";
  const ahead = others.filter(({ box }) => (right ? box.left >= from.right - 4 : box.right <= from.left + 4));
  const edge = right ? Math.min(...ahead.map(({ box }) => box.left)) : Math.max(...ahead.map(({ box }) => box.left));
  const column = ahead.filter(({ box }) => Math.abs(box.left - edge) < 8);
  return best(column, (b) => Math.abs(middle(b) - middle(from)));
}

/**
 * How many chips of a line fit in its room, from the first; the one that is
 * pressed always shows, in the place of the last that would fit. more is the
 * width of the button that has the rest.
 */
export function fitting(widths: readonly number[], gap: number, room: number, more: number, pressed: number): Set<number> {
  const all = new Set(widths.map((_, i) => i));
  const width = (shown: Iterable<number>) => [...shown].reduce((sum, i) => sum + widths[i] + gap, -gap);
  if (width(all) <= room) return all;
  const shown = new Set(all);
  for (let i = widths.length - 1; i > 0 && width(shown) + gap + more > room; i--) if (i !== pressed) shown.delete(i);
  return shown;
}
