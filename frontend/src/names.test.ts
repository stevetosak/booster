import { expect, test } from "vitest";

// The disk of a Mac takes Rail and rail for one name, so an import of one finds
// the other. Linux tells them apart, where such a pair would pass unseen.
test("no two modules differ only in the case of their names", () => {
  const names = Object.keys(import.meta.glob("./**/*.{ts,tsx}")).map((path) => path.replace(/\.tsx?$/, ""));
  const seen = new Map<string, string>();
  const pairs = names.flatMap((name) => {
    const other = seen.get(name.toLowerCase());
    seen.set(name.toLowerCase(), name);
    return other ? [`${other} and ${name}`] : [];
  });
  expect(names.length).toBeGreaterThan(50);
  expect(pairs).toEqual([]);
});
