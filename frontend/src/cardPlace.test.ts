import { describe, expect, test } from "vitest";
import { cardPlace, type Row, type Side } from "./cardPlace";

const window = { width: 1400, height: 900 };
const card = { width: 236, height: 90 };
const at = (row: Row, sides: Side[]) => {
  const { side, left, top, line } = cardPlace(row, card, window, sides);
  return `${side} ${left},${top} line ${line}`;
};

describe("at a row of the tree", () => {
  const row = { left: 10, top: 225, width: 256, height: 24 };
  test("the card stands at its right, level with it", () => {
    expect(at(row, ["right", "left"])).toBe("right 279,192 line 45");
  });
  test("a tree at the window's right side has it at the left", () => {
    expect(at({ ...row, left: 1134 }, ["right", "left"])).toBe("left 885,192 line 45");
  });
  test("near the window's edge the card stays whole, and the line stays at the row", () => {
    expect(at({ ...row, top: 860 }, ["right", "left"])).toBe("right 279,802 line 70");
    expect(at({ ...row, top: 20 }, ["right", "left"])).toBe("right 279,8 line 24");
  });
});

describe("at a box of the map", () => {
  const box = { left: 300, top: 350, width: 226, height: 48 };
  test("the card stands under it where the boxes that it started are at its right, with the line under its mark", () => {
    expect(at(box, ["below", "above"])).toBe("below 300,411 line 22");
  });
  test("at the window's right edge it stands under it too, since the box that started it is at its left", () => {
    expect(at({ ...box, left: 1148 }, ["right", "below", "above"])).toBe("below 1148,411 line 22");
    expect(at({ ...box, left: 1170 }, ["right", "below", "above"])).toBe("below 1156,411 line 36");
  });
  test("over it where there is no room under it", () => {
    expect(at({ ...box, top: 800 }, ["below", "above"])).toBe("above 300,697 line 22");
  });
  test("a window with room on no side has the whole card on the last one", () => {
    expect(cardPlace(box, card, { width: 500, height: 420 }, ["right", "below"])).toMatchObject({ side: "below", left: 256, top: 322 });
  });
});
