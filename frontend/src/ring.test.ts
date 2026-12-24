import { expect, test } from "vitest";
import { ringParts } from "./ring";

const numbers = (part: string) => part.match(/-?[\d.]+/g)!.map(Number);

test("the ring has a part for each, which begin at the top and go round to the right", () => {
  const parts = ringParts(4, 84, 5);
  expect(parts).toHaveLength(4);
  const [x, y, , , , large, sweep, toX, toY] = numbers(parts[0]);
  expect([x > 42, y < 10, large, sweep, toX > 74, toY < 42]).toEqual([true, true, 0, 1, true, true]);
});

test("one alone goes nearly the whole way round", () => {
  const [x, y, , , , large, , toX, toY] = numbers(ringParts(1, 84, 5)[0]);
  expect([large, x > 42, toX < 42, y === toY]).toEqual([1, true, true, true]);
});

test("many of them are still parts, with less room between them", () => {
  for (const part of ringParts(80, 84, 5)) {
    const [x, y, , , , , , toX, toY] = numbers(part);
    expect(Math.hypot(toX - x, toY - y)).toBeGreaterThan(1.4);
  }
});
