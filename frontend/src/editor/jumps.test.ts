import { expect, test } from "vitest";
import { jumpLimit, JumpHistory, type Point } from "./jumps";

const p = (path: string, line: number, column = 0): Point => ({ path, line, column });

test("back returns to where the Operator left, forward to where they were", () => {
  const h = new JumpHistory();
  h.jumped(p("main.go", 6, 14), p("util.go", 4, 5));
  expect(h.back(p("util.go", 5, 2))).toEqual(p("main.go", 6, 14));
  expect(h.back(p("main.go", 6, 14))).toBeNull();
  // Forward goes back to where the cursor was in util.go when it left, not where the jump arrived.
  expect(h.forward(p("main.go", 6, 20))).toEqual(p("util.go", 5, 2));
  expect(h.forward(p("util.go", 5, 2))).toBeNull();
  expect(h.back(p("util.go", 5, 2))).toEqual(p("main.go", 6, 20));
});

test("a jump after back drops the places ahead", () => {
  const h = new JumpHistory();
  h.jumped(p("a.go", 1), p("b.go", 1));
  h.jumped(p("b.go", 3), p("c.go", 1));
  expect(h.back(p("c.go", 1))).toEqual(p("b.go", 3));
  h.jumped(p("b.go", 3), p("d.go", 9));
  expect(h.forward(p("d.go", 9))).toBeNull();
  expect(h.back(p("d.go", 9))).toEqual(p("b.go", 3));
  expect(h.back(p("b.go", 3))).toEqual(p("a.go", 1));
});

test("a jump keeps the place it leaves as the cursor was, also in the same file", () => {
  const h = new JumpHistory();
  h.jumped(p("a.go", 1), p("a.go", 40));
  // The Operator moved from line 40 to 42 before the next jump.
  h.jumped(p("a.go", 42), p("b.go", 7));
  expect(h.back(p("b.go", 7))).toEqual(p("a.go", 42));
  expect(h.back(p("a.go", 42))).toEqual(p("a.go", 1));
});

test("a jump to the same line is no jump", () => {
  const h = new JumpHistory();
  h.jumped(p("a.go", 3, 1), p("a.go", 3, 9));
  expect(h.back(p("a.go", 3, 9))).toBeNull();
});

test("with no jump there is no back and no forward", () => {
  const h = new JumpHistory();
  expect(h.back(p("a.go", 1))).toBeNull();
  expect(h.forward(p("a.go", 1))).toBeNull();
});

test("the history keeps the last places only", () => {
  const h = new JumpHistory();
  for (let i = 0; i < jumpLimit + 10; i++) h.jumped(p(`f${i}.go`, 1), p(`f${i + 1}.go`, 1));
  let steps = 0;
  let here = p(`f${jumpLimit + 10}.go`, 1);
  for (let back = h.back(here); back; back = h.back(here)) {
    here = back;
    steps++;
  }
  expect(steps).toBe(jumpLimit - 1);
  expect(here).toEqual(p("f11.go", 1));
});
