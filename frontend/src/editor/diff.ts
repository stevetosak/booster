/**
 * The way through a review's changes, from the diff Monaco works out: F7 and
 * Shift+F7 go from change to change, and "change n of m" says where the
 * cursor is. No editor here, so that the tests run without one.
 */

/** A change of a diff as Monaco gives it, on the right side: a removal has 0 as its end, and the line above it as its start. */
export interface LineChange {
  modifiedStartLineNumber: number;
  modifiedEndLineNumber: number;
}

/** Where the review on the screen is: the change at the cursor (0 above the first one), and how many there are. */
export interface ReviewPlace {
  at: number;
  of: number;
}

/** "change 2 of 3"; "3 changes" above the first; "" before the diff is worked out. */
export function placeText(p: ReviewPlace | null): string {
  if (!p) return "";
  if (p.of === 0) return "No changes";
  if (p.at === 0) return p.of === 1 ? "1 change" : `${p.of} changes`;
  return `change ${p.at} of ${p.of}`;
}

/** The line on the right side where each change shows: a removal's is the line above it, at least the first. */
export function anchors(changes: readonly LineChange[]): number[] {
  return changes.map((c) => Math.max(c.modifiedStartLineNumber, 1));
}

/** The change at the cursor's line: how many changes start at or above it. */
export function placeAt(anchors: readonly number[], line: number): ReviewPlace {
  return { at: anchors.filter((a) => a <= line).length, of: anchors.length };
}

/** The change that a step goes to from the cursor's line, by its index; null when there is none that way. */
export function stepTo(anchors: readonly number[], line: number, step: 1 | -1): number | null {
  for (let i = step > 0 ? 0 : anchors.length - 1; i >= 0 && i < anchors.length; i += step) {
    if (step > 0 ? anchors[i] > line : anchors[i] < line) return i;
  }
  return null;
}
