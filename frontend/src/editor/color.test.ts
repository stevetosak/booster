import { expect, test } from "vitest";
import { cssToHex, oklchToHex } from "./color";

test("OKLCH converts to sRGB", () => {
  expect(oklchToHex(1, 0, 0)).toBe("#ffffff");
  expect(oklchToHex(0, 0, 0)).toBe("#000000");
  // CSS Color 4's reference values for the sRGB primaries.
  expect(oklchToHex(0.62796, 0.25768, 29.2339)).toBe("#ff0000");
  expect(oklchToHex(0.86644, 0.29483, 142.4953)).toBe("#00ff00");
  expect(oklchToHex(0.45201, 0.31321, 264.052)).toBe("#0000ff");
});

test("a colour outside sRGB is clipped, and alpha comes last", () => {
  expect(oklchToHex(0.7, 0.4, 150)).toMatch(/^#[0-9a-f]{6}$/);
  expect(oklchToHex(1, 0, 0, 0.5)).toBe("#ffffff80");
});

test("the theme reads the colours of tokens.css", () => {
  expect(cssToHex("oklch(1 0 0)")).toBe("#ffffff");
  expect(cssToHex(" oklch(100% 0 0deg / 50%) ")).toBe("#ffffff80");
  expect(cssToHex("oklch(0 0 0 / 0.25)")).toBe("#00000040");
  expect(cssToHex("#AABBCC")).toBe("#aabbcc");
  expect(cssToHex("color-mix(in oklab, oklch(1 0 0) 15%, transparent)")).toBe("#ffffff26");
  expect(cssToHex("color-mix(in oklab, oklch(1 0 0 / 50%) 50%, transparent)")).toBe("#ffffff40");
  expect(cssToHex("color-mix(in oklab, red 10%, transparent)")).toBe("");
  expect(cssToHex("color-mix(in oklab, oklch(1 0 0) 10%, blue)")).toBe("");
  expect(cssToHex("var(--x)")).toBe("");
});

test("the theme reads rgb() as a canvas gives back a theme's other colours", () => {
  expect(cssToHex("rgb(255, 0, 16)")).toBe("#ff0010");
  expect(cssToHex("rgba(0, 0, 0, 0.25)")).toBe("#00000040");
  expect(cssToHex("rgba(1, 2, 3, 1)")).toBe("#010203");
  expect(cssToHex("color-mix(in oklab, rgb(255, 255, 255) 50%, transparent)")).toBe("#ffffff80");
});
