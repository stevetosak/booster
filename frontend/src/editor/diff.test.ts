import { expect, test } from "vitest";
import { anchors, placeAt, placeText, stepTo } from "./diff";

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
