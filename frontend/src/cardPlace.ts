/**
 * Where the card on hover stands: beside its row and level with it, or under or
 * over it, with a short line from the row to the card. No DOM, no React.
 */

export type Side = "right" | "left" | "below" | "above";

interface Size {
  width: number;
  height: number;
}

export interface Row extends Size {
  left: number;
  top: number;
}

export interface CardPlace {
  side: Side;
  left: number;
  top: number;
  /** Where the line meets the card: from its top at a side, else from its left, in px. */
  line: number;
}

/** The length of the line, in px, as tree.css draws it. */
const lineLength = 13;
/** The room between the card and the window's edges, in px. */
const edge = 8;
/** From the row's left to the line under or over it, in px: the row's mark stands there. */
const mark = 22;

/** The place on the first of the sides that has room for the card, else on the last one, whole in the window. */
export function cardPlace(row: Row, card: Size, window: Size, sides: readonly Side[]): CardPlace {
  const level = row.top + row.height / 2;
  const places: Record<Side, Omit<CardPlace, "side" | "line">> = {
    right: { left: row.left + row.width + lineLength, top: level - card.height / 2 },
    left: { left: row.left - lineLength - card.width, top: level - card.height / 2 },
    below: { left: row.left, top: row.top + row.height + lineLength },
    above: { left: row.left, top: row.top - lineLength - card.height },
  };
  const [lastLeft, lastTop] = [window.width - edge - card.width, window.height - edge - card.height];
  const hasRoom: Record<Side, boolean> = {
    right: places.right.left <= lastLeft,
    left: places.left.left >= edge,
    below: places.below.top <= lastTop,
    above: places.above.top >= edge,
  };
  const side = sides.find((s) => hasRoom[s]) ?? sides[sides.length - 1]!;
  const left = Math.max(edge, Math.min(places[side].left, lastLeft));
  const top = Math.max(edge, Math.min(places[side].top, lastTop));
  return { side, left, top, line: side === "right" || side === "left" ? level - top : row.left + mark - left };
}
