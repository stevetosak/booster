import { expect, test } from "vitest";
import { hueOf, turned } from "./oklch";

test("a hue is turned past a full circle, and the rest stays", () => {
  expect(turned("oklch(0.52 0.16 38 / 0.3)", 340)).toBe("oklch(0.52 0.16 18 / 0.3)");
  expect(turned("oklch(0.86 0.1 0)", 255)).toBe("oklch(0.86 0.1 255)");
  expect(turned("oklch(0.5 0.1 20)", -50)).toBe("oklch(0.5 0.1 330)");
});

test("a colour in another form has no hue and stays", () => {
  expect(turned("#ff00aa", 90)).toBe("#ff00aa");
  expect(hueOf("rgb(1 2 3)")).toBeNull();
  expect(hueOf("oklch(0.5 0.125 255)")).toBe(255);
});
