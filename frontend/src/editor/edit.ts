/**
 * The smallest edit that makes one text into another: the part between their
 * common start and their common end. A reload puts the text on disk into the
 * editor with it, so that the cursor, the scroll and the undo stay where the
 * change does not reach. No editor here.
 */

export interface TextEdit {
  /** Where the old text's changed part starts and ends, in UTF-16 units. */
  start: number;
  end: number;
  /** What takes its place. */
  text: string;
}

/** The edit from old to next; null when they are the same. */
export function textEdit(old: string, next: string): TextEdit | null {
  if (old === next) return null;
  const max = Math.min(old.length, next.length);
  let start = 0;
  while (start < max && old.charCodeAt(start) === next.charCodeAt(start)) start++;
  while (start > 0 && (splits(old, start) || splits(next, start))) start--;
  let tail = 0;
  while (tail < max - start && old.charCodeAt(old.length - 1 - tail) === next.charCodeAt(next.length - 1 - tail)) tail++;
  while (tail > 0 && (splits(old, old.length - tail) || splits(next, next.length - tail))) tail--;
  return { start, end: old.length - tail, text: next.slice(start, next.length - tail) };
}

/**
 * A place inside a surrogate pair or a CRLF: the editor moves such a place,
 * so an edit starts and ends outside them.
 */
function splits(t: string, i: number): boolean {
  if (i <= 0 || i >= t.length) return false;
  const [a, b] = [t.charCodeAt(i - 1), t.charCodeAt(i)];
  return (a >= 0xd800 && a <= 0xdbff && b >= 0xdc00 && b <= 0xdfff) || (a === 13 && b === 10);
}

/** Applies an edit to a text, as the editor does. */
export function applyEdit(text: string, e: TextEdit): string {
  return text.slice(0, e.start) + e.text + text.slice(e.end);
}
