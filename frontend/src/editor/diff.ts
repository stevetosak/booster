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

/** A change of a diff on both sides: an end of 0 means no lines on that side, and the line above it as the start. */
export interface BothSides extends LineChange {
  originalStartLineNumber: number;
  originalEndLineNumber: number;
}

/**
 * The right side's line for a line of the left side: in a change, the
 * change's first line on the right (for a removal, the line above it);
 * elsewhere the same line, moved by the lines the changes above it add or
 * remove.
 */
export function modifiedLine(changes: readonly BothSides[], line: number): number {
  let moved = 0;
  for (const c of changes) {
    const count = (start: number, end: number) => (end === 0 ? 0 : end - start + 1);
    if (c.originalEndLineNumber > 0 && line >= c.originalStartLineNumber && line <= c.originalEndLineNumber) return Math.max(c.modifiedStartLineNumber, 1);
    const last = c.originalEndLineNumber > 0 ? c.originalEndLineNumber : c.originalStartLineNumber;
    if (last >= line) break;
    moved += count(c.modifiedStartLineNumber, c.modifiedEndLineNumber) - count(c.originalStartLineNumber, c.originalEndLineNumber);
  }
  return Math.max(line + moved, 1);
}

/** The lines a change spans on one side, first to last; an end of 0 means none on that side. */
export type Span = readonly [start: number, end: number];

/** A run of lines, first to last. */
export type Lines = [from: number, to: number];

/** The lines of one side that the changes span, as runs. */
export function changedLines(spans: readonly Span[]): Lines[] {
  return spans.filter(([start, end]) => end > 0).map(([start, end]): Lines => [start, end]);
}

/** The runs of lines of one side that no change spans: the context the review can let recede. */
export function contextLines(spans: readonly Span[], lineCount: number): Lines[] {
  const runs: Lines[] = [];
  let next = 1;
  for (const [start, end] of [...changedLines(spans)].sort((a, b) => a[0] - b[0])) {
    if (start > next) runs.push([next, start - 1]);
    next = Math.max(next, end + 1);
  }
  if (next <= lineCount) runs.push([next, lineCount]);
  return runs;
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
