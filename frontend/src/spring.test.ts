import { expect, test } from "vitest";
import { wayLeft } from "./spring";

test("a spring begins with its whole way, comes near its end fast and rests there", () => {
  const spring = { stiffness: 340, damping: 30 };
  expect(wayLeft(spring, 0)).toBe(1);
  expect(wayLeft(spring, 0.12)).toBeLessThan(0.45);
  const least = Math.min(...Array.from({ length: 100 }, (_, i) => wayLeft(spring, i / 100)));
  expect(least).toBeLessThan(0);
  expect(least).toBeGreaterThan(-0.03); // it passes its end by less than a thirtieth
  expect(Math.abs(wayLeft(spring, 0.7))).toBeLessThan(0.001);
});

test("a softer one stays behind it", () => {
  for (const t of [0.05, 0.1, 0.2]) expect(wayLeft({ stiffness: 170, damping: 24 }, t)).toBeGreaterThan(wayLeft({ stiffness: 340, damping: 30 }, t));
});
