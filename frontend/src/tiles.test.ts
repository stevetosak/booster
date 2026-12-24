import { describe, expect, test } from "vitest";
import { nextTile, type Place } from "./tiles";

/** n tiles in lines of so many. */
const grid = (n: number, columns: number): Place[] => Array.from({ length: n }, (_, i) => ({ left: (i % columns) * 100, top: Math.floor(i / columns) * 100, width: 90 }));

/** Eight tiles in lines of three: 0 1 2 / 3 4 5 / 6 7. */
const go = (key: string, at: number, n = 8) => nextTile(`Arrow${key}`, at, grid(n, 3));

describe("a key in tiles", () => {
  test("goes along a line, on to the next one, and round at the ends", () => {
    expect([go("Right", 0), go("Right", 2), go("Right", 7)]).toEqual([1, 3, 0]);
    expect([go("Left", 1), go("Left", 3), go("Left", 0)]).toEqual([0, 2, 7]);
  });
  test("goes down and up to the nearest tile of the line there, and round", () => {
    expect([go("Down", 1), go("Down", 4), go("Down", 5), go("Down", 7)]).toEqual([4, 7, 7, 1]);
    expect([go("Up", 4), go("Up", 1), go("Up", 2)]).toEqual([1, 7, 7]);
  });
  test("stays where one line is all, up and down", () => {
    expect([go("Down", 1, 2), go("Up", 1, 2), go("Up", 0, 1)]).toEqual([1, 1, 0]);
  });
  test("with none chosen it begins at the first tile, or backwards at the last", () => {
    expect(["Right", "Down", "Left", "Up"].map((k) => go(k, -1))).toEqual([0, 0, 7, 7]);
  });
  test("moves nothing with another key, or where no tile is", () => {
    expect([nextTile("Enter", 0, grid(8, 3)), go("Down", 0, 0)]).toEqual([null, null]);
  });
});

describe("a key in tiles under a field", () => {
  /** Four marks in lines of three, and three small ones that stand closer below them: 0 1 2 / 3 / 4 5 6. */
  const places = [...grid(4, 3), ...[110, 170, 260].map((left) => ({ left, top: 220, width: 50 }))];
  const under = (key: string, at: number) => nextTile(`Arrow${key}`, at, places, true);

  test("the field lies on the way: past the last tile, before the first, and above the first line", () => {
    expect([under("Right", 6), under("Left", 0), under("Up", 1), under("Down", 5)]).toEqual([-1, -1, -1, -1]);
    expect([under("Down", -1), under("Up", -1)]).toEqual([0, 6]);
  });
  test("in the field Right and Left are the text's own", () => {
    expect([under("Right", -1), under("Left", -1)]).toEqual([null, null]);
  });
  test("a line of other tiles is a line of its own", () => {
    expect([under("Down", 1), under("Down", 3), under("Right", 3), under("Up", 6)]).toEqual([3, 4, 4, 3]);
  });
});
