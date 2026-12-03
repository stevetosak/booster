import { expect, test } from "vitest";
import { fileScheme, Schemes } from "./schemes";

test("each checkout has a scheme of its own for the files outside it, and keeps it", () => {
  const s = new Schemes();
  const a = s.outsideOf("/w/app");
  const b = s.outsideOf("/w/lib");
  expect(a).not.toBe(b);
  expect(s.outsideOf("/w/app")).toBe(a);
  expect([a, b]).not.toContain(fileScheme);
  // A URI scheme: a letter, then letters, digits, "+", "-" or ".".
  for (const scheme of [a, b, fileScheme]) expect(scheme).toMatch(/^[a-z][a-z0-9+.-]*$/);
});

test("a scheme of outside files tells its checkout", () => {
  const s = new Schemes();
  const a = s.outsideOf("/w/app");
  s.outsideOf("/w/lib");
  expect(s.checkoutOf(a)).toBe("/w/app");
  expect(s.checkoutOf(fileScheme)).toBeNull();
  expect(s.checkoutOf("booster-out-9")).toBeNull();
});
