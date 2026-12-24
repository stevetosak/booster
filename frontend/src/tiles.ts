/** Where a key leads in tiles that stand in rows of so many. No DOM, no React. */

/**
 * The next of n tiles, or null for a key that moves nothing. The end of a row
 * leads on to the next row, and past the last tile it goes round. Down goes to
 * the last tile where the last row has no place below, and Up from the first
 * row to the lowest one of the column.
 */
export function nextTile(key: string, at: number, n: number, columns: number): number | null {
  if (n === 0) return null;
  const lastRow = Math.floor((n - 1) / columns);
  switch (key) {
    case "ArrowRight":
      return (at + 1) % n;
    case "ArrowLeft":
      return (at - 1 + n) % n;
    case "ArrowDown":
      if (Math.floor(at / columns) === lastRow) return at % columns;
      return Math.min(at + columns, n - 1);
    case "ArrowUp": {
      if (at >= columns) return at - columns;
      const lowest = lastRow * columns + at;
      return lowest < n ? lowest : Math.max(at, lowest - columns);
    }
    default:
      return null;
  }
}
