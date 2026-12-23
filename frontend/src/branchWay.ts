/** The lit line of a new session: from its Agent to the chosen checkout, and on to where the session begins. No DOM, no React. */

/** What the line runs between, all measured in the box that it is drawn over. */
export interface BranchEnds {
  /** The line that the checkouts hang from, and where it leaves the Agent. */
  trunk: { x: number; top: number };
  /** The chosen checkout's row: its middle, where its words begin and where they end. */
  row: { y: number; start: number; end: number };
  /** The middle of the new session's dot. */
  dot: { x: number; y: number };
}

/** The two parts of the line; the words of the checkout stand between them. */
export interface BranchWay {
  down: string;
  on: string;
}

/** How round the line's corners are, and how far from the dot's middle it ends. */
const bend = 9;
const halo = 8;

/**
 * The line goes down from the Agent and turns into the row. From the row it
 * goes straight to the dot, or turns up or down to it when the row is not at
 * the dot's height; a small step between the two is one curve.
 */
export function branchWay({ trunk, row, dot }: BranchEnds): BranchWay {
  const { y } = row;
  const down = `M${trunk.x} ${Math.min(trunk.top, y - bend)}V${y - bend}Q${trunk.x} ${y} ${trunk.x + bend} ${y}H${row.start}`;
  const step = y - dot.y;
  if (Math.abs(step) < bend + halo) {
    const middle = (row.end + dot.x - halo) / 2;
    return { down, on: step === 0 ? `M${row.end} ${y}H${dot.x - halo}` : `M${row.end} ${y}C${middle} ${y} ${middle} ${dot.y} ${dot.x - halo} ${dot.y}` };
  }
  const side = Math.sign(step);
  return { down, on: `M${row.end} ${y}H${dot.x - bend}Q${dot.x} ${y} ${dot.x} ${y - side * bend}V${dot.y + side * halo}` };
}
