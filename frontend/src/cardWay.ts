/** The line from a card to one that can take it. No DOM, no React. */

export interface Point {
  x: number;
  y: number;
}

/** How far from the card the lines part, and how round their corners are. */
const partsAfter = 30;
const bend = 12;

/** Straight, where the two are at one height; else up or down a line beside the card that all of them share. */
export function cardWay(from: Point, to: Point): string {
  const step = to.y - from.y;
  if (Math.abs(step) < 2) return `M${from.x} ${from.y}H${to.x}`;
  const round = Math.min(bend, Math.abs(step) / 2);
  const down = Math.sign(step) * round;
  const x = from.x + partsAfter;
  return `M${from.x} ${from.y}H${x - round}Q${x} ${from.y} ${x} ${from.y + down}V${to.y - down}Q${x} ${to.y} ${x + round} ${to.y}H${to.x}`;
}
