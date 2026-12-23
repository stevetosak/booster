import { describe, expect, test } from "vitest";
import { lightPath, openShape, pillShape } from "./islandPlace";

const pill = { x: 600, y: 9, width: 200, height: 36 };

test("the pill's box is read field by field, as a DOMRect gives it", () => {
  class Rect {
    get x() { return 600; }
    get y() { return 9; }
    get width() { return 200; }
    get height() { return 36; }
  }
  expect(pillShape(new Rect())).toEqual({ ...pill, radius: 18 });
});

test("the open island hangs from the pill, about its middle", () => {
  expect(openShape(pill, { width: 540, height: 130 }, 1400)).toEqual({ x: 430, y: 9, width: 540, height: 130, radius: 28 });
  expect(openShape(pill, { width: 300, height: 48 }, 1400).radius).toBe(24);
});

test("it stands on whole pixels, also under a pill that does not", () => {
  expect(openShape({ ...pill, x: 603.6, width: 192.77 }, { width: 680, height: 594 }, 1400).x).toBe(360);
});

test("it moves in where the window ends", () => {
  expect(openShape({ ...pill, x: 100 }, { width: 540, height: 130 }, 1000).x).toBe(12);
  expect(openShape({ ...pill, x: 700 }, { width: 540, height: 130 }, 1000).x).toBe(448);
});

describe("the light of a question", () => {
  const well = { x: 280, y: 54, width: 900, height: 800, radius: 18 };
  const list = { x: 0, y: 90, width: 280, height: 700 };
  const row = { x: 10, y: 300, width: 260, height: 28 };

  test("runs from the row along the well's edge into the pill", () => {
    expect(lightPath(row, list, well, pill)).toBe("M270 314H274Q280 314 280 304V72A18 18 0 0 1 298 54H630Q640 54 640 45");
  });

  test("from the right side it runs the other way round", () => {
    expect(lightPath({ ...row, x: 1190 }, { ...list, x: 1180 }, well, pill)).toBe("M1190 314H1186Q1180 314 1180 304V72A18 18 0 0 0 1162 54H770Q760 54 760 45");
  });

  test("has no way from a row that the list does not show, or one in the well", () => {
    expect(lightPath({ ...row, y: 900 }, list, well, pill)).toBeNull();
    expect(lightPath({ ...row, height: 0 }, list, well, pill)).toBeNull();
    expect(lightPath({ ...row, x: 400 }, { ...list, x: 390 }, well, pill)).toBeNull();
  });
});
