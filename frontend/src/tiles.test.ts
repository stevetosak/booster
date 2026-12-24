import { describe, expect, test } from "vitest";
import { nextTile } from "./tiles";

/** Eight tiles in rows of three: 0 1 2 / 3 4 5 / 6 7. */
const go = (key: string, at: number, n = 8) => nextTile(`Arrow${key}`, at, n, 3);

describe("a key in tiles", () => {
  test("goes along a row, on to the next one, and round at the ends", () => {
    expect([go("Right", 0), go("Right", 2), go("Right", 7)]).toEqual([1, 3, 0]);
    expect([go("Left", 1), go("Left", 3), go("Left", 0)]).toEqual([0, 2, 7]);
  });
  test("goes down the column, to the last tile where the last row ends before it, and round", () => {
    expect([go("Down", 1), go("Down", 4), go("Down", 5), go("Down", 7)]).toEqual([4, 7, 7, 1]);
  });
  test("goes up the column, and from the first row to its lowest tile", () => {
    expect([go("Up", 4), go("Up", 1), go("Up", 2)]).toEqual([1, 7, 5]);
  });
  test("stays where one row is all, up and down", () => {
    expect([go("Down", 1, 2), go("Up", 1, 2), go("Up", 0, 1)]).toEqual([1, 1, 0]);
  });
  test("moves nothing with another key, or where no tile is", () => {
    expect([nextTile("Enter", 0, 8, 3), go("Down", 0, 0)]).toEqual([null, null]);
  });
});
