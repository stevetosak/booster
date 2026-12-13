import { expect, test } from "vitest";
import { dropAt, moveItem, stepTo } from "./railOrder";

test.each([
  [0, 2, "bca"],
  [2, 0, "cab"],
  [1, 1, "abc"],
  [0, 9, "bca"],
  [2, -1, "cab"],
  [5, 0, "abc"],
])("moveItem from %i to %i", (from, to, want) => expect(moveItem([..."abc"], from, to).join("")).toBe(want));

// Three rows of 28 px from y 100: their middles are 114, 142 and 170.
const middles = [114, 142, 170];

test.each([
  [0, 100, { before: 0, to: 0 }], // over itself: no move
  [0, 130, { before: 1, to: 0 }], // before the next row: still its place
  [0, 150, { before: 2, to: 1 }],
  [0, 300, { before: 3, to: 2 }], // after the last
  [2, 100, { before: 0, to: 0 }],
  [2, 120, { before: 1, to: 1 }],
  [1, 113, { before: 0, to: 0 }],
])("the row at %i dropped at y %i", (from, y, want) => expect(dropAt(middles, y, from)).toEqual(want));

test("stepTo stays in the list", () => {
  expect(stepTo(0, -1, 3)).toBe(0);
  expect(stepTo(0, 1, 3)).toBe(1);
  expect(stepTo(2, 1, 3)).toBe(2);
  expect(stepTo(2, -1, 3)).toBe(1);
});
