import { expect, test } from "vitest";
import { branchWay } from "./branchWay";

const way = (y: number) => branchWay({ trunk: { x: 32, top: 42 }, row: { y, start: 46, end: 140 }, dot: { x: 258, y: 63 } });

test("the line goes down from the Agent into the chosen checkout", () => {
  expect(way(63).down).toBe("M32 42V54Q32 63 41 63H46");
  expect(way(144).down).toBe("M32 42V135Q32 144 41 144H46");
});

test("from a checkout at the dot's height it goes straight on", () => {
  expect(way(63).on).toBe("M140 63H250");
});

test("from one below it turns up to the dot, and from one above down", () => {
  expect(way(144).on).toBe("M140 144H249Q258 144 258 135V71");
  expect(way(30).on).toBe("M140 30H249Q258 30 258 39V55");
});

test("a list that is scrolled by a part of a row leaves a small step, which is one curve", () => {
  expect(way(70).on).toBe("M140 70C195 70 195 63 250 63");
  expect(way(45).down).toBe("M32 36V36Q32 45 41 45H46"); // the row is so near the Agent that the line begins higher
});
