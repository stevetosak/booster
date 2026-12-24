import { expect, test } from "vitest";
import { even, soft, turnsAt } from "./mapLights";

test("a light begins and ends softly, and one that goes on is even", () => {
  expect([soft(0), soft(0.5), soft(1)]).toEqual([0, 0.5, 1]);
  expect(soft(0.1)).toBeLessThan(0.05);
  expect(1 - soft(0.9)).toBeLessThan(0.05);
  expect(even(0.3)).toBe(0.3);
});

test("the streaks behind a light turn with its way and never the long way round", () => {
  /** A way to the left that goes down a little and then up: its direction passes from 180 to -180 degrees. */
  const turns = turnsAt([{ x: 40, y: 0 }, { x: 30, y: 1 }, { x: 20, y: 1 }, { x: 10, y: 0 }, { x: 0, y: -1 }]);
  for (const [i, turn] of turns.slice(1).entries()) expect(Math.abs(turn - turns[i])).toBeLessThan(0.3);
  expect(turnsAt([{ x: 0, y: 0 }, { x: 0, y: 10 }])).toEqual([Math.PI / 2, Math.PI / 2]);
});
