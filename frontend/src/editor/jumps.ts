/**
 * Back and forward through a checkout's jumps, as in JetBrains: a jump is a
 * move to another file, or to a definition, a usage or a hit in the same file.
 * The place a jump leaves is kept as the cursor was when it left, so that back
 * returns to where the Operator was, not to where they arrived. No editor.
 */

/** A place in a file of the checkout: its path as the code room has it, a line from 1 and a column from 0. */
export interface Point {
  path: string;
  line: number;
  column: number;
}

/** How many places the history keeps. */
export const jumpLimit = 100;

export class JumpHistory {
  private points: Point[] = [];
  /** The place the Operator is at now, in points. */
  private at = -1;

  /** A jump from a place to another: a later forward goes nowhere. */
  jumped(from: Point, to: Point): void {
    if (from.path === to.path && from.line === to.line) return;
    this.points = this.points.slice(0, this.at + 1);
    this.points[Math.max(0, this.at)] = from;
    this.points.push(to);
    if (this.points.length > jumpLimit) this.points.splice(0, this.points.length - jumpLimit);
    this.at = this.points.length - 1;
  }

  /** The place before the jump to here, or null at the first. */
  back(here: Point): Point | null {
    return this.move(here, -1);
  }

  /** The place after the jump from here, or null at the last. */
  forward(here: Point): Point | null {
    return this.move(here, 1);
  }

  private move(here: Point, step: 1 | -1): Point | null {
    const next = this.at + step;
    if (this.at < 0 || next < 0 || next >= this.points.length) return null;
    this.points[this.at] = here;
    this.at = next;
    return this.points[next];
  }
}
