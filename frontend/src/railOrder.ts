/** How the rail's rows move in the Operator's own order. No DOM, no React. */

/** How far a pressed row moves before it is a drag, not a click. */
export const dragThreshold = 4;

/** The list with the item at from put at to; a place outside the list is its end. */
export function moveItem<T>(list: readonly T[], from: number, to: number): T[] {
  if (from < 0 || from >= list.length) return [...list];
  const rest = list.filter((_, i) => i !== from);
  rest.splice(Math.min(Math.max(to, 0), rest.length), 0, list[from]);
  return rest;
}

/** Where a dragged row lands. */
export interface Drop {
  /** The row the drop line sits before; the number of rows puts it after the last. */
  before: number;
  /** The dragged row's place after the move: the core's index. */
  to: number;
}

/**
 * Where the row at from lands when the pointer is at y: before the first row
 * whose middle is below the pointer.
 */
export function dropAt(middles: readonly number[], y: number, from: number): Drop {
  const at = middles.findIndex((m) => y < m);
  const before = at < 0 ? middles.length : at;
  return { before, to: before > from ? before - 1 : before };
}

/** The place of a row moved one step up (-1) or down (1), kept in the list. */
export function stepTo(index: number, step: -1 | 1, count: number): number {
  return Math.min(Math.max(index + step, 0), count - 1);
}
