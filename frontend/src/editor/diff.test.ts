import { expect, test } from "vitest";
import { anchors, changedLines, contextLines, modifiedLine, placeAt, placeText, stepTo, type BothSides } from "./diff";

// Lines 3 to 4 changed, lines after 9 were removed, line 1 of the old text was removed.
const changes = [
  { modifiedStartLineNumber: 0, modifiedEndLineNumber: 0 },
  { modifiedStartLineNumber: 3, modifiedEndLineNumber: 4 },
  { modifiedStartLineNumber: 9, modifiedEndLineNumber: 0 },
];

test("a change shows at its first line, a removal at the line above it", () => {
  expect(anchors(changes)).toEqual([1, 3, 9]);
});

test("change n of m counts the changes that start at or above the cursor", () => {
  const a = [3, 9];
  expect(placeAt(a, 1)).toEqual({ at: 0, of: 2 });
  expect(placeAt(a, 3)).toEqual({ at: 1, of: 2 });
  expect(placeAt(a, 5)).toEqual({ at: 1, of: 2 });
  expect(placeAt(a, 20)).toEqual({ at: 2, of: 2 });
  expect(placeAt([], 1)).toEqual({ at: 0, of: 0 });
});

test("the head says where the review is", () => {
  expect(placeText(null)).toBe("");
  expect(placeText({ at: 0, of: 0 })).toBe("No changes");
  expect(placeText({ at: 0, of: 1 })).toBe("1 change");
  expect(placeText({ at: 0, of: 3 })).toBe("3 changes");
  expect(placeText({ at: 2, of: 3 })).toBe("change 2 of 3");
});

test("F7 goes to the next change, Shift+F7 to the one before, and none past the ends", () => {
  const a = [1, 3, 9];
  expect(stepTo(a, 1, 1)).toBe(1);
  expect(stepTo(a, 5, 1)).toBe(2);
  expect(stepTo(a, 9, 1)).toBeNull();
  expect(stepTo(a, 9, -1)).toBe(1);
  expect(stepTo(a, 5, -1)).toBe(1); // the start of the change the cursor is in
  expect(stepTo(a, 1, -1)).toBeNull();
  expect(stepTo([], 1, 1)).toBeNull();
});

test("the context of a side is every line no change spans; a side a change does not reach has none of its lines", () => {
  // On the right: lines 3 to 4 changed, nothing at the removal after 9; on the left: line 1, and 8 to 10.
  const right: [number, number][] = [[3, 4], [9, 0]];
  const left: [number, number][] = [[1, 1], [8, 10]];
  expect(changedLines(right)).toEqual([[3, 4]]);
  expect(contextLines(right, 12)).toEqual([[1, 2], [5, 12]]);
  expect(contextLines(left, 10)).toEqual([[2, 7]]);
  expect(contextLines([], 3)).toEqual([[1, 3]]);
  expect(contextLines([[1, 3]], 3)).toEqual([]);
});

test("a line of the left side is found on the right side, moved by the changes above it", () => {
  const change = (o: [number, number], m: [number, number]): BothSides => ({
    originalStartLineNumber: o[0],
    originalEndLineNumber: o[1],
    modifiedStartLineNumber: m[0],
    modifiedEndLineNumber: m[1],
  });
  // Lines 2-3 became four lines; two lines came after line 8; lines 10-11 went, after the right side's line 13.
  const changes = [change([2, 3], [2, 5]), change([8, 0], [11, 12]), change([10, 11], [13, 0])];
  expect([1, 2, 3, 4, 8, 9].map((l) => modifiedLine(changes, l))).toEqual([1, 2, 2, 6, 10, 13]);
  expect([10, 11, 12].map((l) => modifiedLine(changes, l))).toEqual([13, 13, 14]);
  expect(modifiedLine([change([1, 1], [0, 0])], 1)).toBe(1); // a removal at the top: the first line
  expect(modifiedLine([], 7)).toBe(7);
});
